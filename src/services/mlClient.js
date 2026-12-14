import crypto from 'node:crypto';
import { cacheGet, cacheSet } from './cache.js';
import {
  computeLocalTextEmbedding,
  getValidatedRfThreshold,
  localEvaluateModels,
  localMatchWithShap,
  localPredictPriceWithShap,
  warmUpLocalMlEngine,
} from './localMlEngine.js';
import {
  CLIP_MODEL_ID,
  SBERT_MODEL_ID,
  cosineDot,
  embedImageBase64WithTransformers,
  embedTextWithTransformers,
  extractVisualFeaturesWithTransformers,
  getTransformersStatus,
  warmUpTransformersModels,
} from './transformersEngine.js';

export { getValidatedRfThreshold };

let mlWarmUpState = {
  state: 'idle',
  startedAt: null,
  completedAt: null,
  durationMs: null,
  rfTrained: false,
  xgbTrained: false,
  validatedRfThreshold: 0.5,
  error: null,
};
let mlWarmUpPromise = null;

export async function warmUpMlPipeline() {
  if (mlWarmUpState.state === 'ready') return mlWarmUpState;
  if (!mlWarmUpPromise) {
    const started = Date.now();
    mlWarmUpState = {
      ...mlWarmUpState,
      state: 'warming',
      startedAt: new Date(started).toISOString(),
      error: null,
    };
    mlWarmUpPromise = (async () => {
      try {
        await warmUpTransformersModels();
        const engineInfo = await warmUpLocalMlEngine();
        const tfStatus = getTransformersStatus();
        mlWarmUpState = {
          state: tfStatus.sbert.loaded && tfStatus.clip.loaded && engineInfo.rfTrained ? 'ready' : 'degraded',
          startedAt: mlWarmUpState.startedAt,
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - started,
          rfTrained: engineInfo.rfTrained,
          xgbTrained: engineInfo.xgbTrained,
          validatedRfThreshold: engineInfo.validatedRfThreshold,
          error: null,
        };
      } catch (err) {
        mlWarmUpState = {
          ...mlWarmUpState,
          state: 'degraded',
          completedAt: new Date().toISOString(),
          durationMs: Date.now() - started,
          error: err instanceof Error ? err.message : String(err),
        };
      } finally {
        mlWarmUpPromise = null;
      }
      return mlWarmUpState;
    })();
  }
  return mlWarmUpPromise;
}

function getOptionalMlServiceUrl() {
  return (process.env.ML_SERVICE_URL || '').trim().replace(/\/+$/, '');
}

async function fetchOptionalFastApi(pathname, options = {}, timeoutMs = 4500) {
  const baseUrl = getOptionalMlServiceUrl();
  if (!baseUrl) return null;
  try {
    const res = await fetch(`${baseUrl}${pathname}`, {
      ...options,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function getTextEmbedding(text) {
  const clean = String(text || '').trim();
  if (!clean) return null;
  const cacheKey = `emb:text:v2:${crypto.createHash('sha256').update(clean.toLowerCase()).digest('hex').slice(0, 20)}`;
  const cached = await cacheGet(cacheKey);
  if (cached?.embedding) return cached;

  // 1. Optional external FastAPI ML microservice (only when ML_SERVICE_URL is explicitly configured)
  const remote = await fetchOptionalFastApi('/embed/text', {
    method: 'POST',
    body: JSON.stringify({ text: clean }),
  });
  if (remote && Array.isArray(remote.embedding) && remote.embedding.length === 384) {
    await cacheSet(cacheKey, remote, 3600);
    return remote;
  }

  // 2. Built-in Node.js Transformers.js Sentence-BERT (Xenova/all-MiniLM-L6-v2, 384-dim)
  try {
    const tfVec = await embedTextWithTransformers(clean);
    if (tfVec && tfVec.length === 384) {
      const payload = {
        model: SBERT_MODEL_ID,
        dimensions: 384,
        embedding: tfVec,
        runtimeSource: 'transformers-js-node',
      };
      await cacheSet(cacheKey, payload, 3600);
      return payload;
    }
  } catch (err) {
    console.warn('[MlClient] Transformers.js text embedding fallback:', err instanceof Error ? err.message : String(err));
  }

  // 3. Deterministic offline fallback
  const localVec = computeLocalTextEmbedding(clean, 384);
  const localPayload = {
    model: 'local-hashed-ngram-384',
    dimensions: 384,
    embedding: localVec,
    runtimeSource: 'node-ml-engine',
  };
  await cacheSet(cacheKey, localPayload, 3600);
  return localPayload;
}

export async function getImageEmbedding(imageBase64, mimeType = 'image/jpeg') {
  if (!imageBase64) return null;

  // 1. Optional external FastAPI CLIP service (only when ML_SERVICE_URL is explicitly set)
  const remote = await fetchOptionalFastApi(
    '/embed/image',
    {
      method: 'POST',
      body: JSON.stringify({ imageBase64 }),
    },
    8000
  );
  if (remote && Array.isArray(remote.embedding) && remote.embedding.length === 512) {
    return remote;
  }

  // 2. Built-in Node.js Transformers.js CLIP Vision (Xenova/clip-vit-base-patch32, 512-dim)
  try {
    const clipVec = await embedImageBase64WithTransformers(imageBase64, mimeType);
    if (clipVec && clipVec.length === 512) {
      return {
        model: CLIP_MODEL_ID,
        dimensions: 512,
        embedding: clipVec,
        runtimeSource: 'transformers-js-node',
      };
    }
  } catch (err) {
    console.warn('[MlClient] Transformers.js CLIP image embedding skipped:', err instanceof Error ? err.message : String(err));
  }

  return null;
}

export async function classifyProductMatch(params) {
  const { titleA, titleB, brandA = '', brandB = '', priceA = 0, priceB = 0 } = params;
  const digest = crypto
    .createHash('sha256')
    .update(`${titleA}|${titleB}|${brandA}|${brandB}|${priceA}|${priceB}`.toLowerCase())
    .digest('hex')
    .slice(0, 20);
  const cacheKey = `ml:match:v2:${digest}`;
  const cached = await cacheGet(cacheKey);
  if (cached) return { ...cached, cached: true };

  const remote = await fetchOptionalFastApi('/match', {
    method: 'POST',
    body: JSON.stringify({ titleA, titleB, brandA, brandB, priceA, priceB }),
  });

  const result =
    remote || (await localMatchWithShap({ titleA, titleB, brandA, brandB, priceA, priceB }));
  await cacheSet(cacheKey, result, 1800);
  return result;
}

export async function predictFuturePrice(historyPrices, targetMonth = null) {
  const remote = await fetchOptionalFastApi('/predict-price', {
    method: 'POST',
    body: JSON.stringify({ historyPrices, targetMonth }),
  });
  if (remote) return remote;
  return localPredictPriceWithShap(historyPrices, targetMonth);
}

export async function getMlEvaluationMetrics() {
  const remote = await fetchOptionalFastApi('/evaluate', { method: 'GET' }, 6000);
  if (remote) {
    return { ...remote, fastApiConnected: true, mlServiceOptional: true };
  }
  const localMetrics = await localEvaluateModels();
  return {
    ...localMetrics,
    fastApiConnected: false,
    mlServiceOptional: true,
    transformers: getTransformersStatus(),
  };
}

export async function getVisualFeaturesForImage({ imageUrl = '', imageBase64 = '', mimeType = 'image/jpeg', fetchImageFn = null }) {
  const cleanUrl = String(imageUrl || '').trim();
  const cleanB64 = String(imageBase64 || '').trim();
  if (!cleanUrl && !cleanB64) return null;

  const keySeed = cleanUrl
    ? `url:${cleanUrl}`
    : `b64:${cleanB64.slice(0, 128)}:${cleanB64.length}`;
  const cacheKey = `vis:clipcolor:v1:${crypto.createHash('sha256').update(keySeed).digest('hex').slice(0, 24)}`;
  const cached = await cacheGet(cacheKey);
  if (cached?.embedding && cached?.embedding.length === 512) {
    return cached;
  }

  let effectiveB64 = cleanB64;
  let effectiveMime = mimeType || 'image/jpeg';
  if (!effectiveB64 && cleanUrl && typeof fetchImageFn === 'function') {
    try {
      const fetched = await fetchImageFn(cleanUrl);
      effectiveB64 = fetched?.base64 || '';
      effectiveMime = fetched?.mimeType || 'image/jpeg';
    } catch {
      return null;
    }
  }
  if (!effectiveB64) return null;

  try {
    const features = await extractVisualFeaturesWithTransformers(effectiveB64, effectiveMime);
    if (features && features.embedding?.length === 512) {
      await cacheSet(cacheKey, features, 21600);
      return features;
    }
  } catch (err) {
    console.warn('[MlClient] Visual feature extraction failed:', err instanceof Error ? err.message : String(err));
  }
  return null;
}

/**
 * Verifies visual similarity between a source product photo and candidate store thumbnails
 * using CLIP ViT-B/32 (512-dim shape/semantics) + 64-bin non-white RGB foreground color histogram.
 *
 * Modes:
 *  - 'strict': Used when listing titles are generic (e.g. "INOVERA Women Evening Clutch" without SKU).
 *              Requires high CLIP similarity (>= 0.87) AND strong foreground color match (>= 0.72).
 *  - 'guard':  Used as a false-positive guard on text-matched listings.
 *              Rejects clearly different products (clip < 0.75, or clip < 0.85 with color < 0.45).
 */
export async function verifyVisualProductCandidates({
  sourceImageUrl = '',
  sourceImageBase64 = '',
  sourceMimeType = 'image/jpeg',
  candidates = [],
  fetchImageFn = null,
  mode = 'guard',
}) {
  const safeCandidates = Array.isArray(candidates) ? candidates.slice(0, 8) : [];
  if (safeCandidates.length === 0) {
    return { verified: false, model: CLIP_MODEL_ID, results: [] };
  }

  const srcFeatures = await getVisualFeaturesForImage({
    imageUrl: sourceImageUrl,
    imageBase64: sourceImageBase64,
    mimeType: sourceMimeType,
    fetchImageFn,
  });

  if (!srcFeatures) {
    return {
      verified: false,
      model: CLIP_MODEL_ID,
      results: safeCandidates.map((c, idx) => ({
        id: c?.id ?? String(idx),
        checked: false,
        clipSimilarity: null,
        colorSimilarity: null,
        combinedScore: null,
        visualMatch: mode !== 'strict',
      })),
    };
  }

  const results = await Promise.all(
    safeCandidates.map(async (cand, idx) => {
      const id = cand?.id ?? String(idx);
      const candUrl = String(cand?.imageUrl || '').trim();
      const candB64 = String(cand?.imageBase64 || '').trim();
      if (!candUrl && !candB64) {
        return {
          id,
          checked: false,
          clipSimilarity: null,
          colorSimilarity: null,
          combinedScore: null,
          visualMatch: mode !== 'strict',
        };
      }

      const candFeatures = await getVisualFeaturesForImage({
        imageUrl: candUrl,
        imageBase64: candB64,
        fetchImageFn,
      });

      if (!candFeatures) {
        return {
          id,
          checked: false,
          clipSimilarity: null,
          colorSimilarity: null,
          combinedScore: null,
          visualMatch: mode !== 'strict',
        };
      }

      const clipSimilarity = cosineDot(srcFeatures.embedding, candFeatures.embedding);
      const colorSimilarity =
        srcFeatures.colorHistogram && candFeatures.colorHistogram
          ? cosineDot(srcFeatures.colorHistogram, candFeatures.colorHistogram)
          : 0.75;
      const combinedScore = Number((0.68 * clipSimilarity + 0.32 * colorSimilarity).toFixed(4));

      let visualMatch = false;
      if (mode === 'strict') {
        visualMatch = clipSimilarity >= 0.87 && colorSimilarity >= 0.72 && combinedScore >= 0.84;
      } else {
        // Guard mode: reject visually distinct designs or strongly conflicting colors
        const clearlyDifferentDesign = clipSimilarity < 0.75;
        const conflictingColorAndDesign = clipSimilarity < 0.86 && colorSimilarity < 0.48;
        visualMatch = !clearlyDifferentDesign && !conflictingColorAndDesign;
      }

      return {
        id,
        checked: true,
        clipSimilarity: Number(clipSimilarity.toFixed(4)),
        colorSimilarity: Number(colorSimilarity.toFixed(4)),
        combinedScore,
        visualMatch,
      };
    })
  );

  return {
    verified: true,
    model: CLIP_MODEL_ID,
    results,
  };
}

export async function checkMlServiceHealth() {
  const configured = Boolean(getOptionalMlServiceUrl());
  const remote = configured ? await fetchOptionalFastApi('/health', { method: 'GET' }, 2000) : null;
  return {
    mode: remote ? 'external-fastapi' : 'in-process-transformers-js',
    mlServiceUrlOptional: true,
    fastApiConfigured: configured,
    fastApiConnected: Boolean(remote),
    fastApiDetails: remote || null,
    warmUp: mlWarmUpState,
    validatedRfThreshold: getValidatedRfThreshold(),
    inProcessTransformers: getTransformersStatus(),
  };
}
