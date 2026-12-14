import path from 'node:path';
import {
  AutoProcessor,
  CLIPVisionModelWithProjection,
  RawImage,
  env,
  pipeline,
} from '@huggingface/transformers';

// Persist downloaded ONNX models locally so subsequent runs are instant
env.cacheDir = process.env.TRANSFORMERS_CACHE_DIR || path.resolve(process.cwd(), '.cache/transformers');

export const SBERT_MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
export const CLIP_MODEL_ID = 'Xenova/clip-vit-base-patch32';

let sbertPromise = null;
let sbertReady = false;
let sbertError = null;
let sbertLoadTimeMs = null;

let clipPromise = null;
let clipReady = false;
let clipError = null;
let clipLoadTimeMs = null;

let warmUpPromise = null;
let warmUpState = 'idle';
let warmUpDurationMs = null;
let warmUpCompletedAt = null;

async function getSbertExtractor() {
  if (!sbertPromise) {
    const started = Date.now();
    sbertPromise = pipeline('feature-extraction', SBERT_MODEL_ID, { dtype: 'q8' })
      .then((ext) => {
        sbertReady = true;
        sbertError = null;
        sbertLoadTimeMs = Date.now() - started;
        return ext;
      })
      .catch((err) => {
        sbertPromise = null;
        sbertReady = false;
        sbertError = err instanceof Error ? err.message : String(err);
        throw err;
      });
  }
  return sbertPromise;
}

async function getClipVisionPipeline() {
  if (!clipPromise) {
    const started = Date.now();
    clipPromise = Promise.all([
      AutoProcessor.from_pretrained(CLIP_MODEL_ID),
      CLIPVisionModelWithProjection.from_pretrained(CLIP_MODEL_ID, { dtype: 'q8' }),
    ])
      .then(([processor, visionModel]) => {
        clipReady = true;
        clipError = null;
        clipLoadTimeMs = Date.now() - started;
        return { processor, visionModel };
      })
      .catch((err) => {
        clipPromise = null;
        clipReady = false;
        clipError = err instanceof Error ? err.message : String(err);
        throw err;
      });
  }
  return clipPromise;
}

export async function warmUpTransformersModels() {
  if (sbertReady && clipReady) {
    warmUpState = 'ready';
    return getTransformersStatus();
  }
  if (!warmUpPromise) {
    warmUpState = 'warming';
    const started = Date.now();
    warmUpPromise = Promise.allSettled([getSbertExtractor(), getClipVisionPipeline()])
      .then(() => {
        warmUpDurationMs = Date.now() - started;
        warmUpCompletedAt = new Date().toISOString();
        warmUpState = sbertReady && clipReady ? 'ready' : 'degraded';
        return getTransformersStatus();
      })
      .finally(() => {
        warmUpPromise = null;
      });
  }
  return warmUpPromise;
}

function l2Normalize(values) {
  let normSq = 0;
  for (let i = 0; i < values.length; i += 1) {
    normSq += values[i] * values[i];
  }
  const norm = Math.sqrt(normSq) || 1;
  return values.map((v) => Number((v / norm).toFixed(6)));
}

/**
 * Computes a real 384-dimensional L2-normalized Sentence-BERT embedding inside Node.js via Transformers.js.
 */
export async function embedTextWithTransformers(text) {
  const clean = String(text || '').trim();
  if (!clean) return null;
  const extractor = await getSbertExtractor();
  const output = await extractor(clean, { pooling: 'mean', normalize: true });
  const vec = Array.from(output.data, (v) => Number(Number(v).toFixed(6)));
  return vec.length === 384 ? vec : null;
}

/**
 * Computes 384-dimensional Sentence-BERT embeddings for an array of titles in small batches.
 */
export async function embedTextBatchWithTransformers(texts, batchSize = 24) {
  const extractor = await getSbertExtractor();
  const results = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize).map((t) => String(t || '').trim() || 'product');
    const output = await extractor(slice, { pooling: 'mean', normalize: true });
    const dims = output.dims?.[output.dims.length - 1] || 384;
    const data = output.data;
    for (let row = 0; row < slice.length; row += 1) {
      const start = row * dims;
      const vec = new Array(dims);
      for (let col = 0; col < dims; col += 1) {
        vec[col] = Number(Number(data[start + col]).toFixed(6));
      }
      results.push(vec);
    }
  }
  return results;
}

/**
 * Computes a 64-bin L2-normalized RGB color histogram over non-white foreground pixels
 * (ignoring studio white backgrounds R>238, G>238, B>238) so visual verification distinguishes
 * same-silhouette bags/clothing in different colors (e.g. Black vs Gold/Brown).
 */
function computeForegroundColorHistogram(rawImage) {
  const data = rawImage?.data;
  const channels = Number(rawImage?.channels || 3);
  if (!data || !data.length || channels < 3) return null;

  const bins = new Float32Array(64); // 4x4x4 RGB color cube
  const totalPixels = Math.floor(data.length / channels);
  const stride = Math.max(1, Math.floor(totalPixels / 12000)); // sample up to ~12k pixels for <1ms speed
  let foregroundCount = 0;

  for (let p = 0; p < totalPixels; p += stride) {
    const idx = p * channels;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = channels >= 4 ? data[idx + 3] : 255;
    if (a < 40) continue;
    // Skip near-white e-commerce studio background
    if (r > 236 && g > 236 && b > 236) continue;
    const ri = r >> 6; // 0..3
    const gi = g >> 6;
    const bi = b >> 6;
    bins[(ri << 4) | (gi << 2) | bi] += 1;
    foregroundCount += 1;
  }

  // Fallback for all-white products (e.g., white AirPods / white sneakers): include all opaque pixels
  if (foregroundCount < 25) {
    bins.fill(0);
    for (let p = 0; p < totalPixels; p += stride) {
      const idx = p * channels;
      const a = channels >= 4 ? data[idx + 3] : 255;
      if (a < 40) continue;
      const ri = data[idx] >> 6;
      const gi = data[idx + 1] >> 6;
      const bi = data[idx + 2] >> 6;
      bins[(ri << 4) | (gi << 2) | bi] += 1;
    }
  }

  return l2Normalize(Array.from(bins));
}

export function cosineDot(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== vecB.length || vecA.length === 0) {
    return 0;
  }
  let dot = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    dot += vecA[i] * vecB[i];
  }
  return Math.max(-1, Math.min(1, Number(dot.toFixed(6))));
}

/**
 * Computes BOTH a 512-dim CLIP visual embedding and a 64-bin foreground RGB color histogram
 * in a single image decode pass inside Node.js via Transformers.js.
 */
export async function extractVisualFeaturesWithTransformers(imageBase64, mimeType = 'image/jpeg') {
  const rawStr = String(imageBase64 || '').trim();
  if (!rawStr) return null;

  const dataUriMatch = rawStr.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  const effectiveMime = dataUriMatch ? dataUriMatch[1] : mimeType || 'image/jpeg';
  const pureBase64 = dataUriMatch ? dataUriMatch[2] : rawStr;

  const { processor, visionModel } = await getClipVisionPipeline();
  const buffer = Buffer.from(pureBase64, 'base64');
  const blob = new Blob([buffer], { type: effectiveMime });
  const rawImage = await RawImage.fromBlob(blob);
  const colorHistogram = computeForegroundColorHistogram(rawImage);
  const inputs = await processor(rawImage);
  const { image_embeds } = await visionModel(inputs);
  const embedding = l2Normalize(Array.from(image_embeds.data));
  if (embedding.length !== 512) return null;
  return { embedding, colorHistogram };
}

/**
 * Computes a real 512-dimensional L2-normalized CLIP image embedding inside Node.js via Transformers.js.
 */
export async function embedImageBase64WithTransformers(imageBase64, mimeType = 'image/jpeg') {
  const features = await extractVisualFeaturesWithTransformers(imageBase64, mimeType);
  return features ? features.embedding : null;
}

export function getTransformersStatus() {
  return {
    engine: 'transformers.js (@huggingface/transformers)',
    warmUpState,
    warmUpDurationMs,
    warmUpCompletedAt,
    sbert: {
      model: SBERT_MODEL_ID,
      dimensions: 384,
      loaded: sbertReady,
      loadTimeMs: sbertLoadTimeMs,
      error: sbertError,
    },
    clip: {
      model: CLIP_MODEL_ID,
      dimensions: 512,
      loaded: clipReady,
      loadTimeMs: clipLoadTimeMs,
      error: clipError,
    },
  };
}
