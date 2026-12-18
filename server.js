import "dotenv/config";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import swaggerUi from "swagger-ui-express";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { openApiSpec } from "./src/openapi.js";
import { cacheGet, cacheSet, getCacheStats } from "./src/services/cache.js";
import {
  checkMlServiceHealth,
  classifyProductMatch,
  getImageEmbedding,
  getMlEvaluationMetrics,
  getTextEmbedding,
  getValidatedRfThreshold,
  predictFuturePrice,
  verifyVisualProductCandidates,
  warmUpMlPipeline,
} from "./src/services/mlClient.js";
import { isEmailConfigured } from "./src/services/alertService.js";
import {
  getLastTrackerSummary,
  runAutomatedPriceTrackingCycle,
  startScheduledPriceTracker,
} from "./src/services/priceTracker.js";
import { requireAuth } from "./src/middleware/auth.ts";
import {
  deleteUserWatchlist,
  findSimilarProductsByImageVector,
  findSimilarProductsByTextVector,
  getFreshCanonicalOffers,
  getGenuinePriceHistoryByProductId,
  getGenuinePriceHistoryByTitle,
  getOrCreateUser,
  getRecentCatalogStats,
  getUserAlertNotifications,
  getUserWatchlists,
  saveMlEvaluationRun,
  updateUserWatchlistTarget,
  upsertProductWithPrices,
  upsertUserWatchlist,
} from "./src/db/repository.ts";
import {
  buildCanonicalComparisonResult,
  canonicalStoreNameFromId,
  extractCanonicalProductIdentity,
  getTargetRetailersForCategory,
  hasConflictingColor as hasCanonicalConflictingColor,
  hasSpecificModelToken as hasCanonicalSpecificModelToken,
  normalizeStoreId,
  scoreCanonicalProductMatch,
} from "./src/engine/canonicalProduct.js";
import { searchAllRetailersInParallel } from "./src/services/retailerAdapters.js";
import { safeExternalFetch } from "./src/services/networkGuard.js";
import {
  isValidRetailerProductUrl,
  verifyRetailerOfferOnServer,
} from "./src/services/priceVerifier.js";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3e3;
const ALLOWED_MIME_TYPES = /* @__PURE__ */ new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif"
]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const VISUAL_CACHE_TTL_MS = 30 * 60 * 1e3;
const VISUAL_CACHE_MAX_ENTRIES = 200;
class HttpApiError extends Error {
  status;
  code;
  retryAfterSeconds;
  constructor(status, message, code = "BAD_REQUEST", retryAfterSeconds) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
const visualCompareCache = /* @__PURE__ */ new Map();
const inFlightVisualRequests = /* @__PURE__ */ new Map();
let groundingCooldownUntil = 0;
let plainGeminiCooldownUntil = 0;
const GROUNDING_COOLDOWN_MS = 5 * 60 * 1e3;
const PLAIN_GEMINI_COOLDOWN_MS = 60 * 1e3;
function getCachedVisualResult(key) {
  const entry = visualCompareCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > VISUAL_CACHE_TTL_MS) {
    visualCompareCache.delete(key);
    return null;
  }
  return entry.data;
}
function setCachedVisualResult(key, data) {
  if (visualCompareCache.size >= VISUAL_CACHE_MAX_ENTRIES) {
    const oldestKey = visualCompareCache.keys().next().value;
    if (oldestKey) visualCompareCache.delete(oldestKey);
  }
  visualCompareCache.set(key, { ts: Date.now(), data });
}
function buildVisualCacheKey(params) {
  const imgDigest = params.imageBase64 ? crypto.createHash("sha256").update(params.imageBase64.slice(0, 65536)).digest("hex").slice(0, 16) : params.imageUrl ? crypto.createHash("sha256").update(params.imageUrl.trim()).digest("hex").slice(0, 16) : "noimg";
  const linkDigest = params.productUrl ? crypto.createHash("sha256").update(params.productUrl.trim()).digest("hex").slice(0, 12) : "nolink";
  const normTitle = params.cleanTitle.toLowerCase().replace(/\s+/g, " ").trim();
  const normSite = params.currentSite.toLowerCase().trim();
  return `${normTitle}|${normSite}|${params.currentPrice}|${imgDigest}|${linkDigest}`;
}
function isQuotaOrRateLimitError(err) {
  const msg = err instanceof Error ? err.message : String(err || "");
  const status = err?.status ?? err?.code;
  return status === 429 || /\b429\b|RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(msg);
}
function isTransientUpstreamError(err) {
  const msg = err instanceof Error ? err.message : String(err || "");
  const status = err?.status ?? err?.code;
  return status === 503 || status === 500 || /\b503\b|UNAVAILABLE|overloaded|deadline exceeded/i.test(msg);
}
function normalizeUpstreamGeminiError(err) {
  if (err instanceof HttpApiError) return err;
  const rawMessage = err instanceof Error ? err.message : String(err || "");
  if (isQuotaOrRateLimitError(err)) {
    return new HttpApiError(
      429,
      "Live search temporarily reached the Gemini API quota limit. Wait about 1 minute, check your GEMINI_API_KEY configuration, or open your photo directly in Google Lens.",
      "RATE_LIMITED",
      60
    );
  }
  if (/\b403\b|PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(rawMessage)) {
    return new HttpApiError(
      403,
      "Gemini API authentication failed. Please verify the GEMINI_API_KEY value in your .env file.",
      "AUTH_ERROR"
    );
  }
  if (isTransientUpstreamError(err)) {
    return new HttpApiError(
      503,
      "Live AI search is temporarily busy. Please try again in a few seconds.",
      "UPSTREAM_UNAVAILABLE",
      15
    );
  }
  if (rawMessage.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(rawMessage);
      if (parsed?.error?.code === 429) {
        return new HttpApiError(
          429,
          "Live search temporarily reached the Gemini API quota limit. Wait about 1 minute, check your GEMINI_API_KEY configuration, or open your photo directly in Google Lens.",
          "RATE_LIMITED",
          60
        );
      }
      if (parsed?.error?.message) {
        return new HttpApiError(502, parsed.error.message, "UPSTREAM_ERROR");
      }
    } catch {
    }
  }
  return new HttpApiError(
    400,
    rawMessage || "Could not complete visual product search right now.",
    "VISUAL_SEARCH_ERROR"
  );
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function withTimeout(promise, ms, fallbackValue = null) {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(fallbackValue), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function tryGroundedVisualComparison(ai, userParts) {
  if (Date.now() < groundingCooldownUntil) {
    return { response: null, groundingRateLimited: true };
  }
  const models = [
    { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 9500 },
    { model: "gemini-3.5-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 8500 },
  ];
  for (let i = 0; i < models.length; i += 1) {
    const attempt = models[i];
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: attempt.model,
          contents: [
            {
              role: "user",
              parts: userParts
            }
          ],
          config: {
            tools: [{ googleSearch: {} }],
            thinkingConfig: { thinkingLevel: attempt.thinkingLevel }
          }
        }),
        attempt.timeoutMs,
        null
      );
      if (response) {
        return { response, groundingRateLimited: false };
      }
    } catch (err) {
      if (isQuotaOrRateLimitError(err)) {
        groundingCooldownUntil = Date.now() + GROUNDING_COOLDOWN_MS;
        return { response: null, groundingRateLimited: true };
      }
      if (isTransientUpstreamError(err) && i < models.length - 1) {
        continue;
      }
      if (isTransientUpstreamError(err)) {
        return { response: null, groundingRateLimited: false };
      }
      throw normalizeUpstreamGeminiError(err);
    }
  }
  return { response: null, groundingRateLimited: false };
}
async function identifyProductWithoutGrounding(ai, imageBase64, mimeType, cleanTitle) {
  if (Date.now() < plainGeminiCooldownUntil) {
    return null;
  }
  const parts = [];
  if (imageBase64 && mimeType) {
    parts.push({
      inlineData: {
        mimeType,
        data: imageBase64
      }
    });
  }
  const identifyPrompt = `Identify this exact product accurately for Indian online shopping search.
${cleanTitle ? `Existing listing title: "${cleanTitle}"` : ""}
IMPORTANT: If an image is provided and the listing title is generic or omits the exact model/character/animal/style (for example: "LITTLE GINNIE Cotton Soft Toy" without saying "Unicorn", or "NIKE Sneakers For Men" without saying "Air Force 1 '07"), examine the photo closely to identify the EXACT brand + primary color + specific subject/character/animal/model/style name (e.g. "LITTLE GINNIE Plush Unicorn Soft Toy", "Nike Air Force 1 '07", "Campus First Running Shoes"). Always preserve the brand name from the listing title when present. For fashion bags, clutches, clothing, or jewelry without a printed model code, ALWAYS include the exact primary color and distinctive visual design feature (e.g. "INOVERA Gold Textured Oval Evening Clutch Leaf Clasp"), and set "searchQueryUsed" to "" if there is no unique model name/SKU so we do not falsely match a different design from the same brand.
Respond with ONLY a valid JSON object (no markdown):
{
  "name": "Exact full product name with brand, primary color, specific model/animal/character/style name, and variant/capacity",
  "brand": "Brand name",
  "category": "Category (e.g. Toys, Electronics, Clothing, Shoes, Phones, Beauty, Bags, Accessories)",
  "visualSignature": "Concise visual/variant identifiers including exact color and shape/clasp/pattern",
  "searchQueryUsed": "Clean 3-7 word exact product search query including brand and specific model/animal/character for Indian retail stores (or empty string if no unique model name exists)"
}`;
  parts.push({ text: identifyPrompt });
  const attempts = [
    { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, delayBeforeMs: 0, timeoutMs: 11000 },
    { model: "gemini-3.5-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, delayBeforeMs: 250, timeoutMs: 10000 }
  ];
  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    if (attempt.delayBeforeMs > 0) await sleep(attempt.delayBeforeMs);
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: attempt.model,
          contents: [{ role: "user", parts }],
          config: {
            responseMimeType: "application/json",
            thinkingConfig: { thinkingLevel: attempt.thinkingLevel }
          }
        }),
        attempt.timeoutMs,
        null
      );
      if (!response) continue;
      const parsed = extractJsonObject(response.text || "");
      if (parsed) return parsed;
    } catch (err) {
      if (isQuotaOrRateLimitError(err)) {
        if (i === attempts.length - 1) {
          plainGeminiCooldownUntil = Date.now() + PLAIN_GEMINI_COOLDOWN_MS;
          if (!cleanTitle) {
            throw normalizeUpstreamGeminiError(err);
          }
          return null;
        }
        continue;
      }
      if (isTransientUpstreamError(err) && i < attempts.length - 1) {
        continue;
      }
      if (!cleanTitle) {
        throw normalizeUpstreamGeminiError(err);
      }
      return null;
    }
  }
  return null;
}
// Legacy single-store regex scrapers removed — unified parallel retailer adapters
// live in src/services/retailerAdapters.js with centralized networkGuard & priceVerifier checks.
async function filterMatchesByVisualSimilarity(matches, visualOpts = {}, mode = "guard") {
  const list = Array.isArray(matches) ? matches : [];
  if (list.length === 0) return [];
  const hasSourceImage = Boolean(visualOpts?.sourceImageBase64 || visualOpts?.sourceImageUrl);
  if (!hasSourceImage) {
    return mode === "strict" ? [] : list;
  }
  const withImages = list.map((m, idx) => ({ ...m, _visId: String(idx) }));
  const checkable = withImages.filter((m) => Boolean(m.imageUrl));
  if (checkable.length === 0) {
    return mode === "strict" ? [] : list;
  }
  try {
    const ver = await verifyVisualProductCandidates({
      sourceImageUrl: visualOpts.sourceImageUrl || "",
      sourceImageBase64: visualOpts.sourceImageBase64 || "",
      sourceMimeType: visualOpts.sourceMimeType || "image/jpeg",
      candidates: checkable.map((m) => ({ id: m._visId, imageUrl: m.imageUrl, title: m.productTitle })),
      fetchImageFn: fetchSafeRemoteImage,
      mode
    });
    const byId = new Map((ver?.results || []).map((r) => [String(r.id), r]));
    const filtered = [];
    for (const m of withImages) {
      const vr = byId.get(m._visId);
      if (!vr) {
        if (mode !== "strict") filtered.push(m);
        continue;
      }
      if (!vr.visualMatch) continue;
      filtered.push({
        ...m,
        clipSimilarity: vr.clipSimilarity,
        colorSimilarity: vr.colorSimilarity,
        visualCombinedScore: vr.combinedScore
      });
    }
    return filtered;
  } catch {
    return mode === "strict" ? [] : list;
  }
}

async function fetchDirectIndianStoreMatches(query, brandHint = "", visualOpts = {}) {
  const trimmed = String(query || "").trim();
  const hasSourceImage = Boolean(visualOpts?.sourceImageBase64 || visualOpts?.sourceImageUrl);
  const identity = extractCanonicalProductIdentity(trimmed, brandHint);
  const hasSpecific = trimmed.length >= 3 && hasCanonicalSpecificModelToken(trimmed, brandHint);

  // Generic-titled fashion/bag/accessory products (e.g. "INOVERA Women Evening Clutch" with no SKU):
  // NEVER trust text-only matches! Only accept same-brand candidates verified via strict CLIP + RGB color similarity.
  if (!hasSpecific) {
    if (!hasSourceImage || trimmed.length < 3) {
      return { matches: [], sources: [], unavailableOffers: [], retailerStatuses: [] };
    }
    const visualRes = await searchAllRetailersInParallel({
      identity,
      targetTitle: trimmed,
      brandHint,
      visualOnlyMode: true,
    });
    const verifiedVisual = await filterMatchesByVisualSimilarity(visualRes.offers, visualOpts, "strict");
    verifiedVisual.sort((a, b) => (b.visualCombinedScore || 0) - (a.visualCombinedScore || 0) || Number(a.priceINR) - Number(b.priceINR));
    const best = verifiedVisual.slice(0, 1);
    const sources = best.filter((m) => typeof m.url === "string" && m.url.startsWith("http")).map((m) => ({
      title: `${m.storeName} \xB7 ${m.productTitle || trimmed}`,
      url: String(m.url)
    }));
    return {
      matches: best,
      sources,
      unavailableOffers: visualRes.unavailableOffers,
      retailerStatuses: visualRes.retailerStatuses,
    };
  }

  const adapterRes = await searchAllRetailersInParallel({
    identity,
    targetTitle: trimmed,
    brandHint,
    referencePrice: Number(visualOpts?.referencePrice || 0),
    skipStoreIds: Array.isArray(visualOpts?.skipStoreIds) ? visualOpts.skipStoreIds : [],
    visualOnlyMode: false,
  });

  let combined = adapterRes.offers || [];

  // Apply CLIP + foreground RGB color guard whenever a source product image is available
  if (hasSourceImage && combined.length > 0) {
    combined = await filterMatchesByVisualSimilarity(combined, visualOpts, "guard");
  }

  // Keep best verified listing per canonical storeId
  const perStore = [];
  const seenStores = new Set();
  combined.sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0) || Number(a.priceINR) - Number(b.priceINR));
  for (const m of combined) {
    const sk = normalizeStoreId(m.storeId || m.storeName);
    if (!sk || seenStores.has(sk)) continue;
    seenStores.add(sk);
    perStore.push(m);
  }
  perStore.sort((a, b) => Number(a.priceINR) - Number(b.priceINR));
  const sources = perStore.filter((m) => typeof m.url === "string" && m.url.startsWith("http")).map((m) => ({
    title: `${m.storeName} \xB7 ${m.productTitle || trimmed}`,
    url: String(m.url)
  }));
  return {
    matches: perStore,
    sources,
    unavailableOffers: adapterRes.unavailableOffers || [],
    retailerStatuses: adapterRes.retailerStatuses || [],
  };
}
function formatINR(value) {
  const safe = Math.max(0, Math.round(Number(value) || 0));
  return "\u20B9" + new Intl.NumberFormat("en-IN").format(safe);
}
function parseINRNumber(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  if (!raw) return 0;
  const cleaned = String(raw).replace(/\s+/g, " ");
  const match = cleaned.match(/([0-9]{1,3}(?:,[0-9]{2,3})+|\d+)(?:\.([0-9]{1,2}))?/);
  if (!match) return 0;
  const parsed = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}
function sanitizeHttpUrl(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return "";
  } catch {
    return "";
  }
}
async function fetchSafeRemoteImage(rawUrl) {
  const res = await safeExternalFetch(rawUrl, {
    method: "GET",
    timeoutMs: 6500,
    maxRedirects: 3,
    headers: {
      Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    }
  });
  if (!res.ok) {
    throw new Error(
      `Could not download image from that store (HTTP ${res.status}). Try uploading a screenshot or saving the product photo directly.`
    );
  }
  const rawContentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const contentLength = Number(res.headers.get("content-length") || 0);
  if (contentLength > MAX_IMAGE_BYTES) {
    throw new Error("Product image is larger than 5 MB. Please upload a smaller image.");
  }
  const arrayBuffer = await res.arrayBuffer();
  if (arrayBuffer.byteLength === 0) {
    throw new Error("Downloaded image was empty.");
  }
  if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("Product image is larger than 5 MB. Please upload a smaller image.");
  }
  let mimeType = rawContentType;
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    const bytes = new Uint8Array(arrayBuffer.slice(0, 12));
    if (bytes[0] === 255 && bytes[1] === 216) mimeType = "image/jpeg";
    else if (bytes[0] === 137 && bytes[1] === 80) mimeType = "image/png";
    else if (bytes[0] === 82 && bytes[1] === 73 && bytes[8] === 87 && bytes[9] === 69)
      mimeType = "image/webp";
    else if (bytes[0] === 71 && bytes[1] === 73) mimeType = "image/gif";
    else {
      throw new Error(
        "That URL did not return a supported PNG/JPG/WebP image. Try saving or screenshotting the product photo and uploading it."
      );
    }
  }
  return {
    base64: Buffer.from(arrayBuffer).toString("base64"),
    mimeType
  };
}
function isLikelyImageAssetUrl(rawUrl) {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    const p = parsed.pathname.toLowerCase();
    if (/\.(jpe?g|png|webp|gif|avif|bmp|jfif)$/i.test(p)) return true;
    if (/media-amazon\.com\/images\/|rukminim\d*\.flixcart\.com\/image\/|assets\.myntassets\.com\/|images-static\.nykaa\.com\/|cdn\.shopify\.com\/s\/files\//i.test(safe)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
function deriveProductHintFromUrl(rawUrl) {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return { storeId: "", storeName: "", slugTitle: "" };
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const storeId = normalizeStoreId(host);
    const storeName = storeId ? canonicalStoreNameFromId(storeId, host) : host.split(".")[0];
    const segments = parsed.pathname
      .split("/")
      .map((s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      })
      .filter(Boolean);
    const genericSeg = new Set([
      "dp", "gp", "product", "products", "p", "buy", "item", "pn", "prn", "pd",
      "ref", "s", "search", "catalog", "bath-and-body", "men", "women", "kids",
      "home", "beauty", "electronics", "fashion", "shoes", "mobiles",
    ]);
    let bestSlug = "";
    for (const seg of segments) {
      const lower = seg.toLowerCase();
      if (genericSeg.has(lower)) continue;
      if (/^(?:b0[a-z0-9]{8}|itm[a-z0-9]+|p-mp\d+|\d{4,}|ref=.*)$/i.test(seg)) continue;
      const readable = seg.replace(/[-_+]+/g, " ").replace(/[^a-zA-Z0-9\s.'&]/g, " ").replace(/\s+/g, " ").trim();
      if (readable.split(" ").length >= 2 && readable.length > bestSlug.length) {
        bestSlug = readable;
      }
    }
    return { storeId, storeName, slugTitle: bestSlug.slice(0, 160) };
  } catch {
    return { storeId: "", storeName: "", slugTitle: "" };
  }
}
async function extractContextFromProductPageUrl(rawUrl) {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return null;
  const derived = deriveProductHintFromUrl(safe);
  const result = {
    url: safe,
    storeId: derived.storeId,
    storeName: derived.storeName,
    title: derived.slugTitle,
    price: 0,
    imageUrl: "",
    verified: false,
  };
  try {
    const verified = await withTimeout(
      verifyRetailerOfferOnServer({
        url: safe,
        storeId: derived.storeId || "",
        storeName: derived.storeName || "",
      }),
      5000,
      null
    );
    if (verified && verified.verified) {
      result.verified = true;
      if (verified.storeId) result.storeId = verified.storeId;
      if (verified.storeName) result.storeName = verified.storeName;
      if (verified.matchedTitle && verified.matchedTitle.length >= 4) {
        result.title = cleanSeoTitle(verified.matchedTitle);
      }
      if (verified.price > 0) result.price = verified.price;
      if (verified.imageUrl) result.imageUrl = sanitizeHttpUrl(verified.imageUrl);
      return result;
    }
  } catch {
    // Non-fatal: fall through to lightweight metadata check or slug hint
  }
  try {
    const res = await withTimeout(
      safeExternalFetch(safe, {
        method: "GET",
        timeoutMs: 4200,
        maxRedirects: 3,
        headers: {
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        },
      }),
      4500,
      null
    );
    if (res && res.ok) {
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("html")) {
        const html = (await res.text()).slice(0, 120000);
        const ogTitle =
          html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']{4,220})["']/i)?.[1] ||
          html.match(/<meta[^>]+content=["']([^"']{4,220})["'][^>]+property=["']og:title["']/i)?.[1] ||
          html.match(/<title[^>]*>([^<]{4,220})<\/title>/i)?.[1] ||
          "";
        const ogImage =
          html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
          html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1] ||
          "";
        const metaPrice =
          html.match(/<meta[^>]+property=["'](?:product|og):price:amount["'][^>]+content=["']([^"']+)["']/i)?.[1] || "";
        if (ogTitle && !/robot|captcha|access denied|attention required/i.test(ogTitle)) {
          const cleanedOg = cleanSeoTitle(
            ogTitle.replace(/\s*[-|:]\s*(?:Buy|Online|Amazon\.in|Flipkart|Myntra|Ajio|Nykaa|Tira|Croma|Tata CLiQ).*$/i, "")
          );
          if (cleanedOg.length >= 4) result.title = cleanedOg;
        }
        const safeOgImg = sanitizeHttpUrl(ogImage);
        if (safeOgImg) result.imageUrl = safeOgImg;
        const parsedMetaPrice = parseINRNumber(metaPrice);
        if (parsedMetaPrice >= 50) result.price = parsedMetaPrice;
      }
    }
  } catch {
    // Non-fatal: slug hint remains available
  }
  return result;
}
function buildStoreFallbackSearchUrl(storeName, query) {
  const lower = storeName.toLowerCase();
  const q = encodeURIComponent(query.trim());
  if (lower.includes("zepto")) return `https://www.zepto.com/search?query=${q}`;
  if (lower.includes("blinkit")) return `https://blinkit.com/s/?q=${q}`;
  if (lower.includes("instamart") || lower.includes("swiggy"))
    return `https://www.swiggy.com/instamart/search?custom_back=true&query=${q}`;
  if (lower.includes("flipkart")) return `https://www.flipkart.com/search?q=${q}`;
  if (lower.includes("amazon")) return `https://www.amazon.in/s?k=${q}`;
  if (lower.includes("myntra"))
    return `https://www.myntra.com/${query.trim().replace(/\s+/g, "-").toLowerCase()}`;
  if (lower.includes("ajio")) return `https://www.ajio.com/search/?text=${q}`;
  if (lower.includes("tatacliq") || lower.includes("tata cliq"))
    return `https://www.tatacliq.com/search/?searchCategory=all&text=${q}`;
  if (lower.includes("nykaa fashion"))
    return `https://www.nykaafashion.com/catalogsearch/result/?q=${q}`;
  if (lower.includes("nykaa")) return `https://www.nykaa.com/search/result/?q=${q}`;
  if (lower.includes("jiomart")) return `https://www.jiomart.com/search/${q}`;
  if (lower.includes("meesho")) return `https://www.meesho.com/search?q=${q}`;
  if (lower.includes("croma")) return `https://www.croma.com/searchB?q=${q}`;
  if (lower.includes("reliance")) return `https://www.reliancedigital.in/search?q=${q}`;
  if (lower.includes("vijay")) return `https://www.vijaysales.com/search/${q}`;
  return `https://www.google.com/search?q=${encodeURIComponent(`${query} ${storeName} India price`)}`;
}
function cleanSeoTitle(rawTitle) {
  return rawTitle.replace(/\|\s*(compatible with|fast charging|pocket size|for\s+iphone|for\s+samsung)[^|]*/gi, "").replace(/\s+/g, " ").trim().slice(0, 180);
}
function extractJsonObject(rawText) {
  if (!rawText) return null;
  const cleaned = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}
function normalizeStoreKey(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}
function isDirectProductPageUrl(rawUrl, storeId = "") {
  if (isValidRetailerProductUrl(rawUrl, storeId)) return true;
  if (storeId) return false;
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    const pathname = parsed.pathname.toLowerCase();
    const full = `${pathname}${parsed.search}`.toLowerCase();
    if (/^\/s(\/|$)|\/(search|searchb|catalogsearch|collections|category|categories|brand|brands|c)(\/|$|\?)|[?&](q|k|text|searchtext|query)=/i.test(full)) {
      return false;
    }
    return /\/(dp|p|pn|prn|pd|product|products|item|buy)\/[^/]+/i.test(pathname);
  } catch {
    return false;
  }
}

function buildCorsOriginAllowlist() {
  const allowed = new Set([
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://localhost:3000",
    "https://127.0.0.1:3000",
  ]);
  const appUrl = String(process.env.APP_URL || "").trim();
  if (appUrl) {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }
  const extra = String(process.env.CORS_ALLOWED_ORIGINS || "");
  for (const raw of extra.split(",")) {
    const item = raw.trim();
    if (!item) continue;
    try {
      allowed.add(new URL(item).origin);
    } catch {
      // ignore malformed entry
    }
  }
  return allowed;
}

const CORS_ALLOWLIST = buildCorsOriginAllowlist();

function isAllowedCorsOrigin(originHeader, req) {
  if (!originHeader || typeof originHeader !== "string") return false;
  const trimmed = originHeader.trim();
  if (CORS_ALLOWLIST.has(trimmed)) return true;
  // Valid unpacked/published Chrome extension origin (32 base-16 chars a-p)
  if (/^chrome-extension:\/\/[a-p]{32}$/.test(trimmed)) return true;
  // Same-origin match against reverse proxy Host / X-Forwarded-Host
  try {
    const parsed = new URL(trimmed);
    const forwardedHost = String(req.headers["x-forwarded-host"] || req.headers.host || "")
      .split(",")[0]
      .trim()
      .toLowerCase();
    if (forwardedHost && parsed.host.toLowerCase() === forwardedHost) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "8mb" }));
  app.use("/api", (req, res, next) => {
    const reqOrigin = req.headers.origin;
    res.setHeader("Vary", "Origin");
    if (reqOrigin) {
      if (isAllowedCorsOrigin(reqOrigin, req)) {
        res.setHeader("Access-Control-Allow-Origin", reqOrigin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Access-Control-Allow-Methods", "POST, GET, PATCH, DELETE, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
        if (req.method === "OPTIONS") {
          res.status(204).end();
          return;
        }
      } else if (req.method === "OPTIONS") {
        res.status(403).json({ error: "Origin not allowed by CORS policy." });
        return;
      }
    } else if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });
  app.get("/api/openapi.json", (_req, res) => {
    res.json(openApiSpec);
  });
  app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec, { customSiteTitle: "NetCheapest India API Docs" }));
  app.get("/api/health", async (_req, res) => {
    const mlHealth = await checkMlServiceHealth();
    res.json({
      status: "ok",
      service: "netcheapest-india",
      cache: getCacheStats(),
      emailAlertsConfigured: isEmailConfigured(),
      ml: mlHealth,
      lastTrackerRun: getLastTrackerSummary(),
    });
  });
  app.post("/api/visual-compare", async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.status(500).json({
          error: "Visual search is not configured yet (missing server GEMINI_API_KEY).",
          code: "MISSING_API_KEY"
        });
        return;
      }
      const body = req.body || {};
      const productTitle = String(body.productTitle || "").trim().slice(0, 260);
      let cleanTitle = cleanSeoTitle(productTitle);
      const brandHint = String(body.brand || "").trim().slice(0, 80);
      let currentSite = String(body.currentSite || "").trim().slice(0, 80);
      let currentPrice = parseINRNumber(body.currentPrice);
      const rawImageUrl = sanitizeHttpUrl(typeof body.imageUrl === "string" ? body.imageUrl.trim() : "");
      const rawProductUrl = sanitizeHttpUrl(typeof body.productUrl === "string" ? body.productUrl.trim() : "") || rawImageUrl;
      let imageBase64 = "";
      let mimeType = "";
      let imageFetchNote = "";
      let effectiveRemoteImageUrl = "";
      if (typeof body.imageBase64 === "string" && body.imageBase64.trim()) {
        const rawB64 = body.imageBase64.trim();
        const dataUriMatch = rawB64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        const candidateMime = (dataUriMatch ? dataUriMatch[1] : body.mimeType || "image/jpeg").toLowerCase().replace("image/jpg", "image/jpeg");
        const stripped = dataUriMatch ? dataUriMatch[2] : rawB64;
        if (!ALLOWED_MIME_TYPES.has(candidateMime)) {
          res.status(400).json({
            error: "Unsupported image format. Please upload a JPG, PNG, WebP, or GIF product photo.",
            code: "INVALID_IMAGE"
          });
          return;
        }
        if (stripped.length > 7e6) {
          res.status(400).json({
            error: "Image is too large. Please upload a photo under 5 MB.",
            code: "IMAGE_TOO_LARGE"
          });
          return;
        }
        imageBase64 = stripped;
        mimeType = candidateMime;
      } else if (!rawImageUrl && !rawProductUrl && cleanTitle.length < 4) {
        res.status(400).json({
          error: "Please upload a product photo, paste a product or image URL, or enter a product title.",
          code: "MISSING_INPUT"
        });
        return;
      }
      const cacheKey = buildVisualCacheKey({
        cleanTitle,
        currentSite,
        currentPrice,
        imageBase64,
        imageUrl: rawImageUrl,
        productUrl: rawProductUrl
      });
      const cached = getCachedVisualResult(cacheKey);
      if (cached) {
        res.json({ ...cached, cached: true });
        return;
      }
      const existingInFlight = inFlightVisualRequests.get(cacheKey);
      if (existingInFlight) {
        const sharedPayload = await existingInFlight;
        res.json({ ...sharedPayload, cached: true });
        return;
      }
      const computePromise = (async () => {
        // Support BOTH uploaded photo + product link (or product/image link alone) without ever failing on webpage links
        const pastedLink = rawProductUrl || rawImageUrl;
        let linkedPageContext = null;
        if (pastedLink) {
          const looksLikeImg = isLikelyImageAssetUrl(pastedLink);
          if (looksLikeImg) {
            effectiveRemoteImageUrl = pastedLink;
            if (!imageBase64) {
              try {
                const fetched = await fetchSafeRemoteImage(pastedLink);
                imageBase64 = fetched.base64;
                mimeType = fetched.mimeType;
              } catch (imgErr) {
                if (cleanTitle.length >= 4) {
                  imageFetchNote = imgErr instanceof Error ? imgErr.message : "Image CDN restricted server download";
                } else {
                  // URL might actually be a webpage rather than a direct image; try extracting product page metadata
                  linkedPageContext = await extractContextFromProductPageUrl(pastedLink);
                  if (!linkedPageContext?.title) {
                    throw imgErr;
                  }
                }
              }
            }
          } else {
            // Treat as product page URL (or unknown URL that might redirect to an image or HTML product page)
            if (!imageBase64) {
              try {
                const fetched = await fetchSafeRemoteImage(pastedLink);
                imageBase64 = fetched.base64;
                mimeType = fetched.mimeType;
                effectiveRemoteImageUrl = pastedLink;
              } catch {
                linkedPageContext = await extractContextFromProductPageUrl(pastedLink);
              }
            } else {
              // User uploaded a photo AND provided a product link: extract store/title/price hints from the link safely
              linkedPageContext = await extractContextFromProductPageUrl(pastedLink);
            }
          }
        }

        if (linkedPageContext) {
          if (!cleanTitle && linkedPageContext.title) {
            cleanTitle = cleanSeoTitle(linkedPageContext.title);
          }
          if (!currentSite && linkedPageContext.storeName) {
            currentSite = linkedPageContext.storeName;
          }
          if (!currentPrice && linkedPageContext.price > 0) {
            currentPrice = linkedPageContext.price;
          }
          if (!imageBase64 && linkedPageContext.imageUrl) {
            effectiveRemoteImageUrl = linkedPageContext.imageUrl;
            try {
              const fetchedOg = await fetchSafeRemoteImage(linkedPageContext.imageUrl);
              imageBase64 = fetchedOg.base64;
              mimeType = fetchedOg.mimeType;
            } catch {
              // Non-fatal: continue with extracted product title & link context
            }
          }
        }

        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: { "User-Agent": "netcheapest-india/1.0" }
          }
        });
        const contextLines = [
          cleanTitle ? `Product title: "${cleanTitle}"` : "",
          linkedPageContext?.url ? `Reference product page URL: ${linkedPageContext.url}` : "",
          currentSite ? `Current site: ${currentSite}` : "",
          currentPrice > 0 ? `Current price: ${formatINR(currentPrice)} (${currentPrice} INR)` : ""
        ].filter(Boolean).join("\n");
        const prompt = `You are a live Indian e-commerce & quick-commerce price comparison engine for NetCheapest India.

TASK:
1. ${imageBase64 ? "Examine the product image (and context/URL if given) to identify the EXACT brand, model, variant/capacity, and color." : "Analyze the exact product title and URL context (brand, model, variant/capacity, color)."}
2. Use Google Search to find live INR selling prices for this EXACT SAME product across Indian sites:
   - Quick-commerce: Zepto (zepto.com), Blinkit (blinkit.com), Swiggy Instamart, BigBasket
   - Marketplaces: Amazon.in, Flipkart, Myntra, Ajio, Tata CLiQ, Nykaa, Nykaa Fashion, JioMart, Meesho
   - Electronics & official brand India stores: Croma, Reliance Digital, Vijay Sales, and official D2C brand websites.
3. RULES:
   - Match the EXACT SAME product & variant only (never mix different capacities or models).
   - Use current SELLING PRICE (not crossed-out MRP).
   - Return ALL matching Indian sites found \u2014 whether LOWER, SAME, or HIGHER than ${currentPrice > 0 ? formatINR(currentPrice) : "each other"}.
   - NEVER invent prices or URLs. Only include verified listings from Google Search.

${contextLines ? `CONTEXT:
${contextLines}
` : ""}
Respond with ONLY a valid JSON object (no markdown fences):
{
  "identifiedProduct": {
    "name": "Exact full product name",
    "brand": "Brand name",
    "category": "Category",
    "visualSignature": "Concise visual/variant identifiers",
    "searchQueryUsed": "Best concise search query for Indian stores"
  },
  "matches": [
    {
      "storeName": "Store name (e.g. Zepto, Blinkit, Flipkart, Amazon.in, DailyObjects, Myntra, Ajio, Croma)",
      "productTitle": "Exact listing title on that site",
      "priceINR": 5279,
      "url": "https://direct-product-url",
      "visualMatchNote": "Short exact-match confirmation",
      "matchConfidence": "exact"
    }
  ],
  "notes": "One short plain-English summary sentence."
}`;
        const userParts = [];
        if (imageBase64 && mimeType) {
          userParts.push({
            inlineData: {
              mimeType,
              data: imageBase64
            }
          });
        }
        userParts.push({ text: prompt });
        const isGenericTitleWithImage = Boolean(imageBase64 && mimeType && !hasCanonicalSpecificModelToken(cleanTitle, brandHint));
        let parsed = null;
        const sourcesMap = /* @__PURE__ */ new Map();
        let rawMatches = [];
        let usedDirectFallback = false;

        const visualOpts = {
          sourceImageBase64: imageBase64,
          sourceMimeType: mimeType,
          sourceImageUrl: effectiveRemoteImageUrl || (isLikelyImageAssetUrl(rawImageUrl) ? rawImageUrl : "")
        };

        if (isGenericTitleWithImage) {
          // Fast-path for generic titles (e.g. "LITTLE GINNIE Cotton Soft Toy", "INOVERA Women Evening Clutch"):
          // 1) Identify exact visual model/color/design using Gemini Vision
          // 2) Query Indian stores WITH strict CLIP + RGB foreground color visual verification
          const plainIdentified = await identifyProductWithoutGrounding(
            ai,
            imageBase64,
            mimeType,
            cleanTitle
          );
          const effectiveQuery = String(
            plainIdentified?.searchQueryUsed || plainIdentified?.name || cleanTitle || ""
          ).trim();
          const effectiveBrand = String(plainIdentified?.brand || brandHint || "").trim();
          const [directData, groundedAttempt] = await Promise.all([
            fetchDirectIndianStoreMatches(effectiveQuery, effectiveBrand, visualOpts),
            tryGroundedVisualComparison(ai, userParts)
          ]);
          if (groundedAttempt.response) {
            const rawText = groundedAttempt.response.text || "";
            const gParsed = extractJsonObject(rawText);
            const groundingChunks = groundedAttempt.response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
            for (const chunk of groundingChunks) {
              const uri = sanitizeHttpUrl(chunk?.web?.uri);
              if (!uri) continue;
              if (!sourcesMap.has(uri)) {
                sourcesMap.set(uri, {
                  title: String(chunk?.web?.title || uri).trim(),
                  url: uri
                });
              }
            }
            if (Array.isArray(gParsed?.matches)) {
              rawMatches.push(...gParsed.matches);
            }
          }
          if (directData.matches.length > 0) {
            rawMatches = [...directData.matches, ...rawMatches];
            for (const src of directData.sources) {
              if (!sourcesMap.has(src.url)) {
                sourcesMap.set(src.url, src);
              }
            }
          }
          parsed = {
            identifiedProduct: plainIdentified || {
              name: cleanTitle || "Identified Product",
              brand: effectiveBrand,
              category: "",
              visualSignature: "",
              searchQueryUsed: effectiveQuery
            },
            matches: rawMatches,
            notes: directData.matches.length > 0 ? "Identified visually from the product photo and verified live on Indian stores." : "Product identified cleanly from the photo."
          };
        } else {
          const groundedAttempt = await tryGroundedVisualComparison(ai, userParts);
          if (groundedAttempt.response) {
            const rawText = groundedAttempt.response.text || "";
            parsed = extractJsonObject(rawText);
            const groundingChunks = groundedAttempt.response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
            for (const chunk of groundingChunks) {
              const uri = sanitizeHttpUrl(chunk?.web?.uri);
              if (!uri) continue;
              if (!sourcesMap.has(uri)) {
                sourcesMap.set(uri, {
                  title: String(chunk?.web?.title || uri).trim(),
                  url: uri
                });
              }
            }
            if (Array.isArray(parsed?.matches)) {
              rawMatches = parsed.matches;
            }
            const groundedQuery = String(
              parsed?.identifiedProduct?.searchQueryUsed || parsed?.identifiedProduct?.name || cleanTitle || ""
            ).trim();
            const groundedBrand = String(parsed?.identifiedProduct?.brand || brandHint || "").trim();
            if (groundedQuery && rawMatches.length < 3) {
              const directSupp = await fetchDirectIndianStoreMatches(groundedQuery, groundedBrand, visualOpts);
              if (directSupp.matches.length > 0) {
                rawMatches = [...rawMatches, ...directSupp.matches];
                for (const src of directSupp.sources) {
                  if (!sourcesMap.has(src.url)) {
                    sourcesMap.set(src.url, src);
                  }
                }
              }
            }
          } else {
            usedDirectFallback = true;
            const plainIdentified = await identifyProductWithoutGrounding(
              ai,
              imageBase64,
              mimeType,
              cleanTitle
            );
            const effectiveQuery = String(
              plainIdentified?.searchQueryUsed || plainIdentified?.name || cleanTitle || ""
            ).trim();
            const effectiveBrand = String(plainIdentified?.brand || brandHint || "").trim();
            const directData = await fetchDirectIndianStoreMatches(effectiveQuery, effectiveBrand, visualOpts);
            rawMatches = directData.matches;
            for (const src of directData.sources) {
              if (!sourcesMap.has(src.url)) {
                sourcesMap.set(src.url, src);
              }
            }
            parsed = {
              identifiedProduct: plainIdentified || {
                name: cleanTitle || "Identified Product",
                brand: effectiveBrand,
                category: "",
                visualSignature: "",
                searchQueryUsed: cleanTitle
              },
              matches: rawMatches,
              notes: directData.matches.length > 0 ? "Live prices fetched directly from Indian retail stores." : "Product identified cleanly. Open Google Lens to inspect matching listings across additional stores."
            };
          }
        }
        const sources = Array.from(sourcesMap.values()).slice(0, 10);
        const rawIdentified = parsed?.identifiedProduct || {};
        const identifiedProduct = {
          name: String(rawIdentified.name || cleanTitle || "Identified Product").trim(),
          brand: String(rawIdentified.brand || brandHint || "").trim(),
          category: String(rawIdentified.category || "").trim(),
          visualSignature: String(rawIdentified.visualSignature || "").trim(),
          searchQueryUsed: String(
            rawIdentified.searchQueryUsed || rawIdentified.name || cleanTitle || ""
          ).trim()
        };
        const currentSiteKey = normalizeStoreKey(currentSite);
        const targetColorRef = `${identifiedProduct.name} ${identifiedProduct.visualSignature} ${cleanTitle}`.trim();
        const dedupedMatches = [];
        const seenKeys = /* @__PURE__ */ new Set();
        for (const item of rawMatches) {
          const storeName = String(item?.storeName || "").trim();
          const priceINR = parseINRNumber(item?.priceINR);
          if (!storeName || priceINR < 50 || priceINR > 2e6) continue;
          const key = `${normalizeStoreKey(storeName)}:${priceINR}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          if (currentPrice > 300 && (priceINR < currentPrice * 0.35 || priceINR > currentPrice * 1.9)) {
            continue;
          }
          const safeUrl = sanitizeHttpUrl(item?.url);
          if (!safeUrl || !isDirectProductPageUrl(safeUrl)) {
            continue;
          }
          const isCurrentStore = Boolean(currentSiteKey) && (normalizeStoreKey(storeName).includes(currentSiteKey) || currentSiteKey.includes(normalizeStoreKey(storeName)));
          if (isCurrentStore && currentPrice > 0) {
            continue;
          }
          const candTitle = String(item?.productTitle || identifiedProduct.name).trim();
          const wasClipVerified = typeof item?.clipSimilarity === "number" && item.clipSimilarity >= 0.87;
          if (!wasClipVerified && hasCanonicalConflictingColor(targetColorRef, candTitle)) {
            continue;
          }
          let relation = "same";
          let diffAmount = 0;
          let relationLabel = "Matched listing";
          if (currentPrice > 0) {
            diffAmount = priceINR - currentPrice;
            if (diffAmount < 0) {
              relation = "lower";
              relationLabel = `Lower by ${formatINR(Math.abs(diffAmount))}`;
            } else if (diffAmount === 0) {
              relation = "same";
              relationLabel = isCurrentStore ? "Current page price" : "Same price";
            } else {
              relation = "higher";
              relationLabel = `Higher by +${formatINR(diffAmount)}`;
            }
          }
          dedupedMatches.push({
            storeName,
            productTitle: candTitle,
            priceINR,
            url: safeUrl,
            imageUrl: sanitizeHttpUrl(item?.imageUrl || ""),
            clipSimilarity: typeof item?.clipSimilarity === "number" ? item.clipSimilarity : undefined,
            colorSimilarity: typeof item?.colorSimilarity === "number" ? item.colorSimilarity : undefined,
            visualMatchNote: String(item?.visualMatchNote || "Verified match from web search").trim(),
            matchConfidence: String(item?.matchConfidence || "").toLowerCase() === "very_similar" ? "very_similar" : "exact",
            relation,
            diffAmount,
            relationLabel,
            isCurrentStore
          });
        }
        dedupedMatches.sort((a, b) => a.priceINR - b.priceINR);
        if (currentPrice === 0 && dedupedMatches.length > 0) {
          const minFound = dedupedMatches[0].priceINR;
          for (const m of dedupedMatches) {
            m.diffAmount = m.priceINR - minFound;
            if (m.diffAmount === 0) {
              m.relation = "lowest";
              m.relationLabel = "Lowest found";
            } else {
              m.relation = "higher";
              m.relationLabel = `Higher by +${formatINR(m.diffAmount)}`;
            }
          }
        }
        let verdictType = "search_results";
        let verdictTitle = "Visual search results across Indian stores";
        let verdictDetail = String(parsed?.notes || "").trim();
        let bestMatch = dedupedMatches[0] || null;
        let savings = 0;
        if (currentPrice > 0) {
          const strictlyCheaper = dedupedMatches.filter((m) => m.priceINR < currentPrice);
          const otherSiteMatches = dedupedMatches.filter((m) => !m.isCurrentStore);
          const samePriceCount = otherSiteMatches.filter((m) => m.priceINR === currentPrice).length;
          const higherPriceCount = otherSiteMatches.filter((m) => m.priceINR > currentPrice).length;
          if (strictlyCheaper.length > 0) {
            bestMatch = strictlyCheaper[0];
            savings = currentPrice - bestMatch.priceINR;
            verdictType = "cheaper_elsewhere";
            verdictTitle = `Same product is cheaper on ${bestMatch.storeName}`;
            verdictDetail = `Found for ${formatINR(bestMatch.priceINR)} \u2014 save ${formatINR(savings)} compared to ${formatINR(currentPrice)}${currentSite ? ` on ${currentSite}` : ""}. All matched stores are listed below for full comparison.`;
          } else {
            verdictType = "lowest_here";
            bestMatch = null;
            verdictTitle = "This is the lowest price available here";
            if (otherSiteMatches.length > 0) {
              const parts = [];
              if (samePriceCount > 0) {
                parts.push(`${samePriceCount} at the same price`);
              }
              if (higherPriceCount > 0) {
                parts.push(`${higherPriceCount} at a higher price`);
              }
              verdictDetail = `We searched Indian marketplaces & quick-commerce stores (including Zepto, Blinkit, Flipkart, Amazon.in & official brand sites) and found ${otherSiteMatches.length} matching listing${otherSiteMatches.length === 1 ? "" : "s"} (${parts.join(" and ")}). All of them are shown below.`;
            } else {
              verdictDetail = verdictDetail || `No lower exact match was found across Indian retail & quick-commerce sites${currentSite ? ` compared to ${currentSite} (${formatINR(currentPrice)})` : ""}.`;
            }
          }
        } else if (dedupedMatches.length > 0) {
          verdictType = "search_results";
          verdictTitle = `Lowest match found on ${dedupedMatches[0].storeName} at ${formatINR(dedupedMatches[0].priceINR)}`;
          verdictDetail = verdictDetail || `Found ${dedupedMatches.length} matching listing${dedupedMatches.length === 1 ? "" : "s"} across Indian stores, sorted from lowest to highest price.`;
        } else {
          verdictType = "search_results";
          verdictTitle = `Identified: ${identifiedProduct.name}`;
          verdictDetail = verdictDetail || "We visually identified the product below. Use the direct store links or Google Lens to inspect live listings.";
        }
        const searchSeed = (identifiedProduct.searchQueryUsed || identifiedProduct.name || cleanTitle).trim();
        const catLower = `${identifiedProduct.category} ${searchSeed}`.toLowerCase();
        const isFashionOrShoes = /shoe|sneaker|cloth|shirt|kurta|dress|jeans|saree|jacket|fashion|apparel/i.test(catLower);
        const isBeauty = /beauty|serum|cream|lipstick|sunscreen|cleanser|perfume|shampoo/i.test(catLower);
        const isElectronics = /phone|laptop|headphone|earbud|speaker|watch|charger|power bank|electronic|tv/i.test(catLower);
        const preferredStores = isBeauty ? ["Amazon.in", "Flipkart", "Nykaa", "Myntra", "Tata CLiQ", "Zepto", "Blinkit"] : isFashionOrShoes ? ["Amazon.in", "Flipkart", "Myntra", "Ajio", "Tata CLiQ", "Meesho"] : isElectronics ? ["Amazon.in", "Flipkart", "Croma", "Reliance Digital", "Tata CLiQ", "Zepto", "Blinkit"] : ["Amazon.in", "Flipkart", "Zepto", "Blinkit", "Meesho", "JioMart", "Tata CLiQ"];
        const storeSearchLinks = searchSeed ? preferredStores.map((storeName) => ({
          storeName,
          url: buildStoreFallbackSearchUrl(storeName, searchSeed)
        })) : [];
        // Enrich visual matches with Random Forest + SBERT + SHAP & persist genuine embeddings/snapshots in PostgreSQL
        if (dedupedMatches.length > 0) {
          const targetLabel = identifiedProduct.name || cleanTitle;
          await Promise.all(
            dedupedMatches.map(async (m) => {
              try {
                const mlMatch = await classifyProductMatch({
                  titleA: targetLabel,
                  titleB: m.productTitle || targetLabel,
                  brandA: identifiedProduct.brand || brandHint,
                  brandB: identifiedProduct.brand || brandHint,
                  priceA: currentPrice || dedupedMatches[0].priceINR,
                  priceB: m.priceINR,
                });
                m.mlMatchConfidence = mlMatch.confidence;
                m.sbertSimilarity = mlMatch.sbertSimilarity;
                m.mlIsMatch = mlMatch.isMatch;
                m.shapExplanation = mlMatch.shapContributions?.slice(0, 4) || [];
              } catch {
                // Non-blocking ML enrichment
              }
            })
          );
          try {
            const [textEmb, imageEmb] = await Promise.all([
              getTextEmbedding(targetLabel),
              imageBase64 ? getImageEmbedding(imageBase64, mimeType) : Promise.resolve(null),
            ]);
            await upsertProductWithPrices({
              title: targetLabel,
              brand: identifiedProduct.brand || brandHint,
              category: identifiedProduct.category || "Shopping",
              imageUrl: rawImageUrl || "",
              textEmbedding: textEmb?.embedding || null,
              imageEmbedding: imageEmb?.embedding || null,
              stores: dedupedMatches.map((m) => ({
                storeId: normalizeStoreKey(m.storeName),
                storeName: m.storeName,
                matchedTitle: m.productTitle || targetLabel,
                price: m.priceINR,
                url: m.url,
                matchScore: m.sbertSimilarity || 0,
                mlMatchConfidence: m.mlMatchConfidence || 0,
                shapExplanation: m.shapExplanation || null,
              })),
              source: "visual_compare",
            });
          } catch (dbErr) {
            console.warn("[VisualCompare] Non-blocking DB persistence skipped:", dbErr instanceof Error ? dbErr.message : String(dbErr));
          }
        }
        const responsePayload = {
          identifiedProduct,
          matches: dedupedMatches,
          sources,
          storeSearchLinks,
          currentSite,
          currentPrice,
          verdictType,
          verdictTitle,
          verdictDetail,
          bestMatch,
          savings,
          usedImage: Boolean(imageBase64),
          usedDirectFallback,
          imageFetchNote: imageFetchNote || void 0
        };
        setCachedVisualResult(cacheKey, responsePayload);
        return responsePayload;
      })();
      inFlightVisualRequests.set(cacheKey, computePromise);
      try {
        const resultPayload = await computePromise;
        res.json(resultPayload);
      } finally {
        inFlightVisualRequests.delete(cacheKey);
      }
    } catch (err) {
      const apiErr = normalizeUpstreamGeminiError(err);
      if (apiErr.retryAfterSeconds) {
        res.setHeader("Retry-After", String(apiErr.retryAfterSeconds));
      }
      if (apiErr.status === 429) {
        console.info(`[VisualCompare] Rate limited (429): ${apiErr.message}`);
      } else {
        console.error(`[VisualCompare] Error (${apiErr.status} ${apiErr.code}):`, apiErr.message);
      }
      res.status(apiErr.status).json({
        error: apiErr.message,
        code: apiErr.code,
        retryAfterSeconds: apiErr.retryAfterSeconds
      });
    }
  });
  // ---- Zero-Trust Canonical Cross-Retailer Offer Registry (Memory + Redis + PostgreSQL) ----
  const CANONICAL_FRESHNESS_MS = 20 * 60 * 1000;
  const canonicalOfferRegistry = new Map();
  const canonicalScanMeta = new Map();

  function getMemoryCanonicalOffers(canonicalId) {
    const entry = canonicalOfferRegistry.get(canonicalId);
    if (!entry) return [];
    const now = Date.now();
    const fresh = [];
    for (const [storeId, offer] of entry.entries()) {
      const ts = new Date(offer.checkedAt || 0).getTime();
      if (now - ts <= CANONICAL_FRESHNESS_MS && offer.priceVerified === true && isValidRetailerProductUrl(offer.url, storeId)) {
        fresh.push(offer);
      } else {
        entry.delete(storeId);
      }
    }
    if (entry.size === 0) canonicalOfferRegistry.delete(canonicalId);
    return fresh;
  }

  function mergeMemoryCanonicalOffers(canonicalId, offers) {
    if (!canonicalId || !Array.isArray(offers) || offers.length === 0) return;
    if (!canonicalOfferRegistry.has(canonicalId)) {
      if (canonicalOfferRegistry.size >= 500) {
        const oldest = canonicalOfferRegistry.keys().next().value;
        if (oldest) canonicalOfferRegistry.delete(oldest);
      }
      canonicalOfferRegistry.set(canonicalId, new Map());
    }
    const storeMap = canonicalOfferRegistry.get(canonicalId);
    for (const offer of offers) {
      const storeId = normalizeStoreId(offer.storeId || offer.storeName);
      if (
        !storeId ||
        offer.priceVerified !== true ||
        !Number.isFinite(offer.price) ||
        offer.price < 50 ||
        !isValidRetailerProductUrl(offer.url, storeId)
      ) {
        continue;
      }
      const existing = storeMap.get(storeId);
      const nextTs = new Date(offer.checkedAt || Date.now()).getTime();
      const prevTs = existing ? new Date(existing.checkedAt || 0).getTime() : 0;
      if (!existing || nextTs >= prevTs) {
        storeMap.set(storeId, {
          ...offer,
          storeId,
          storeName: canonicalStoreNameFromId(storeId, offer.storeName),
          priceVerified: true,
          checkedAt: new Date(nextTs).toISOString(),
        });
      }
    }
  }

  async function runUnifiedCanonicalComparison({
    title,
    brand = "",
    category = "",
    currentSite = "",
    currentSiteId = "",
    currentPrice = 0,
    currentUrl = "",
    imageUrl = "",
    inStock = true,
    referencePrice = 0,
    browserDiscoveredOffers = [],
    browserUnavailableOffers = [],
    browserStatuses = [],
    forceRefresh = false,
    forceSnapshot = false,
    skipServerLiveFetch = false,
  }) {
    const identity = extractCanonicalProductIdentity(title, brand, { category });
    const canonicalId = identity.canonicalId;
    const normCurrentId = normalizeStoreId(currentSiteId || currentSite);
    const safeCurrentUrl = sanitizeHttpUrl(currentUrl);
    const safeImageUrl = sanitizeHttpUrl(imageUrl);
    const redisKey = `canonical:offers:v2:${canonicalId}`;
    const targetRetailers = getTargetRetailersForCategory(identity.category);

    // 1. Load previously backend-verified fresh offers (unless forceRefresh)
    let storedOffers = [];
    let cachedCheckedStoreIds = new Set();
    let cachedStatuses = [];
    let cachedUnavailable = [];
    let dbProductId = null;
    let cacheHit = false;

    if (!forceRefresh) {
      storedOffers.push(...getMemoryCanonicalOffers(canonicalId));
      const memMeta = canonicalScanMeta.get(canonicalId);
      if (memMeta && Date.now() - memMeta.ts <= 10 * 60 * 1000) {
        for (const sid of memMeta.checkedStoreIds || []) cachedCheckedStoreIds.add(sid);
        if (Array.isArray(memMeta.retailerStatuses)) cachedStatuses.push(...memMeta.retailerStatuses);
        if (Array.isArray(memMeta.unavailableOffers)) cachedUnavailable.push(...memMeta.unavailableOffers);
      }

      try {
        const redisCached = await cacheGet(redisKey);
        if (Array.isArray(redisCached?.offers)) {
          for (const o of redisCached.offers) {
            if (o?.priceVerified === true && isValidRetailerProductUrl(o.url, o.storeId)) {
              storedOffers.push(o);
            }
          }
        }
        if (redisCached?.completedScan && Array.isArray(redisCached?.checkedStoreIds)) {
          for (const sid of redisCached.checkedStoreIds) cachedCheckedStoreIds.add(sid);
          if (Array.isArray(redisCached.retailerStatuses)) cachedStatuses.push(...redisCached.retailerStatuses);
          if (Array.isArray(redisCached.unavailableOffers)) cachedUnavailable.push(...redisCached.unavailableOffers);
        }
      } catch {
        // Cache is optional
      }

      // Query PostgreSQL only if we don't already have a completed warm scan in memory/Redis
      if (cachedCheckedStoreIds.size < targetRetailers.length) {
        try {
          const dbRes = await withTimeout(
            getFreshCanonicalOffers(canonicalId, CANONICAL_FRESHNESS_MS),
            3500,
            { productId: null, offers: [] }
          );
          if (dbRes?.productId) dbProductId = dbRes.productId;
          if (Array.isArray(dbRes?.offers)) {
            for (const o of dbRes.offers) {
              const sid = normalizeStoreId(o.storeId || o.storeName);
              if (sid && isValidRetailerProductUrl(o.url, sid)) {
                storedOffers.push({ ...o, storeId: sid, priceVerified: true });
              }
            }
          }
        } catch {
          // PostgreSQL is optional / non-blocking
        }
      }
    }

    // Re-validate stored offers against canonical title score to eliminate any legacy contamination
    storedOffers = storedOffers.filter((o) => {
      const sid = normalizeStoreId(o.storeId || o.storeName);
      if (!sid || !isValidRetailerProductUrl(o.url, sid)) return false;
      if (!o.matchedTitle) return true;
      return scoreCanonicalProductMatch(title, o.matchedTitle, { brandHint: brand || identity.brand }) >= 0.55;
    });

    // 2. Zero-Trust verification of client-supplied URL hints (NEVER trust client prices, similarity, or verified flags!)
    const backendVerifiedClientHints = [];
    const unverifiedOffers = [];
    const unavailableOffers = [...cachedUnavailable];
    const extraStatuses = [...cachedStatuses];

    let verifiedCurrentPrice = 0;
    let currentPriceVerified = false;
    let verifiedCurrentTitle = title;

    const hintVerificationTasks = [];

    if (normCurrentId && (safeCurrentUrl || currentPrice > 0)) {
      if (!safeCurrentUrl || !isValidRetailerProductUrl(safeCurrentUrl, normCurrentId)) {
        unverifiedOffers.push({
          storeId: normCurrentId,
          storeName: canonicalStoreNameFromId(normCurrentId, currentSite),
          matchedTitle: title,
          price: currentPrice,
          url: safeCurrentUrl,
          reason: "Current page URL is not a valid direct product URL for this retailer",
        });
      } else {
        hintVerificationTasks.push(
          withTimeout(
            verifyRetailerOfferOnServer({
              url: safeCurrentUrl,
              storeId: normCurrentId,
              expectedTitle: title,
              brandHint: brand || identity.brand,
              timeoutMs: 6000,
            }),
            6500,
            { ok: false, status: "timeout", reason: "Backend verification timed out" }
          ).then((ver) => {
            if (ver?.ok && ver.priceVerified && ver.inStock && ver.price >= 50) {
              verifiedCurrentPrice = ver.price;
              currentPriceVerified = true;
              verifiedCurrentTitle = ver.matchedTitle || title;
              backendVerifiedClientHints.push({
                storeId: normCurrentId,
                storeName: canonicalStoreNameFromId(normCurrentId, currentSite),
                matchedTitle: verifiedCurrentTitle,
                price: verifiedCurrentPrice,
                url: ver.url || safeCurrentUrl,
                imageUrl: ver.imageUrl || safeImageUrl,
                inStock: true,
                priceVerified: true,
                matchScore: ver.matchScore || 1,
                checkedAt: ver.checkedAt || new Date().toISOString(),
                source: "current_verified",
              });
            } else if (ver?.status === "out_of_stock") {
              unavailableOffers.push({
                storeId: normCurrentId,
                storeName: canonicalStoreNameFromId(normCurrentId, currentSite),
                matchedTitle: ver.matchedTitle || title,
                url: safeCurrentUrl,
                inStock: false,
                reason: ver.reason || "Currently out of stock",
              });
            } else {
              unverifiedOffers.push({
                storeId: normCurrentId,
                storeName: canonicalStoreNameFromId(normCurrentId, currentSite),
                matchedTitle: title,
                price: currentPrice,
                url: safeCurrentUrl,
                reason: ver?.reason || "Client-reported price could not be independently verified by the backend",
              });
            }
          })
        );
      }
    }

    // Validate client browserDiscoveredOffers ONLY as URL hints — verify each on backend (max 4)
    const seenHintStores = new Set(normCurrentId ? [normCurrentId] : []);
    if (Array.isArray(browserDiscoveredOffers)) {
      let verifiedCount = 0;
      for (const raw of browserDiscoveredOffers) {
        const sid = normalizeStoreId(raw?.storeId || raw?.storeName);
        const reportedPrice = parseINRNumber(raw?.price ?? raw?.priceINR);
        const safeUrl = sanitizeHttpUrl(raw?.url);
        const rawTitle = String(raw?.matchedTitle || raw?.title || "").trim().slice(0, 240);
        if (!sid) continue;
        if (!safeUrl || !isValidRetailerProductUrl(safeUrl, sid)) {
          unverifiedOffers.push({
            storeId: sid,
            storeName: canonicalStoreNameFromId(sid, raw?.storeName),
            matchedTitle: rawTitle,
            price: reportedPrice,
            url: safeUrl,
            reason: "Rejected client hint: invalid retailer domain or non-product URL",
          });
          continue;
        }
        if (seenHintStores.has(sid) || verifiedCount >= 4) continue;
        seenHintStores.add(sid);
        verifiedCount += 1;
        hintVerificationTasks.push(
          withTimeout(
            verifyRetailerOfferOnServer({
              url: safeUrl,
              storeId: sid,
              expectedTitle: title,
              brandHint: brand || identity.brand,
              timeoutMs: 6000,
            }),
            6500,
            { ok: false, status: "timeout", reason: "Backend verification timed out" }
          ).then((ver) => {
            if (ver?.ok && ver.priceVerified && ver.inStock && ver.price >= 50) {
              backendVerifiedClientHints.push({
                storeId: sid,
                storeName: canonicalStoreNameFromId(sid, raw?.storeName),
                matchedTitle: ver.matchedTitle || rawTitle || identity.cleanedTitle,
                price: ver.price,
                url: ver.url || safeUrl,
                imageUrl: ver.imageUrl || sanitizeHttpUrl(raw?.imageUrl || ""),
                inStock: true,
                priceVerified: true,
                matchScore: ver.matchScore || 0.85,
                checkedAt: ver.checkedAt || new Date().toISOString(),
                source: "backend_verified_hint",
              });
            } else if (ver?.status === "out_of_stock") {
              unavailableOffers.push({
                storeId: sid,
                storeName: canonicalStoreNameFromId(sid, raw?.storeName),
                matchedTitle: ver.matchedTitle || rawTitle,
                url: safeUrl,
                inStock: false,
                reason: ver.reason || "Out of stock",
              });
            } else {
              unverifiedOffers.push({
                storeId: sid,
                storeName: canonicalStoreNameFromId(sid, raw?.storeName),
                matchedTitle: rawTitle,
                price: reportedPrice,
                url: safeUrl,
                reason: ver?.reason || "Client-submitted offer could not be independently verified by the backend",
              });
            }
          })
        );
      }
    }

    if (Array.isArray(browserUnavailableOffers)) {
      for (const raw of browserUnavailableOffers) {
        const sid = normalizeStoreId(raw?.storeId || raw?.storeName);
        if (!sid) continue;
        unavailableOffers.push({
          storeId: sid,
          storeName: canonicalStoreNameFromId(sid, raw?.storeName),
          matchedTitle: String(raw?.matchedTitle || raw?.title || "").trim().slice(0, 240),
          url: sanitizeHttpUrl(raw?.url || ""),
          inStock: raw?.inStock !== false,
          reason: String(raw?.reason || "Price unavailable").slice(0, 140),
        });
      }
    }

    if (Array.isArray(browserStatuses)) {
      for (const st of browserStatuses) {
        const sid = normalizeStoreId(st?.storeId || st?.storeName);
        if (!sid) continue;
        // Never allow client status to claim "verified" without backend verification
        const safeStatus = String(st?.status || "not_found").slice(0, 40);
        if (safeStatus === "verified") continue;
        extraStatuses.push({
          storeId: sid,
          storeName: canonicalStoreNameFromId(sid, st?.storeName),
          status: safeStatus,
          reason: String(st?.reason || "").slice(0, 140),
          checkedAt: st?.checkedAt || new Date().toISOString(),
        });
      }
    }

    // Wait for backend verification of URL hints first (runs in parallel with zero trust in client numbers)
    if (hintVerificationTasks.length > 0) {
      await Promise.all(hintVerificationTasks);
    }

    // 3. Determine which retailers still need a live parallel backend adapter search
    const alreadyCoveredStoreIds = new Set();
    if (!forceRefresh) {
      for (const sid of cachedCheckedStoreIds) alreadyCoveredStoreIds.add(sid);
      for (const o of storedOffers) {
        const sid = normalizeStoreId(o.storeId || o.storeName);
        if (sid) alreadyCoveredStoreIds.add(sid);
      }
    }
    for (const o of backendVerifiedClientHints) {
      alreadyCoveredStoreIds.add(o.storeId);
    }

    const missingStores = forceRefresh
      ? targetRetailers.filter((id) => !(currentPriceVerified && id === normCurrentId))
      : targetRetailers.filter((id) => !alreadyCoveredStoreIds.has(id));

    let serverOffers = [];
    let serverUnavailable = [];
    let serverStatuses = [];

    const effectiveRefPrice = verifiedCurrentPrice > 0 ? verifiedCurrentPrice : referencePrice;

    if (!skipServerLiveFetch && missingStores.length > 0 && identity.hasSpecificModel) {
      const skipIds = targetRetailers.filter((id) => !missingStores.includes(id));
      const directData = await fetchDirectIndianStoreMatches(title, brand || identity.brand, {
        sourceImageUrl: safeImageUrl,
        referencePrice: effectiveRefPrice,
        skipStoreIds: skipIds,
      });
      serverOffers = (directData.matches || [])
        .filter((m) => {
          const sid = normalizeStoreId(m.storeId || m.storeName);
          return sid && isValidRetailerProductUrl(m.url, sid);
        })
        .map((m) => ({
          storeId: normalizeStoreId(m.storeId || m.storeName),
          storeName: canonicalStoreNameFromId(m.storeId || m.storeName, m.storeName),
          matchedTitle: m.matchedTitle || m.productTitle || identity.cleanedTitle,
          price: parseINRNumber(m.price ?? m.priceINR),
          url: sanitizeHttpUrl(m.url),
          imageUrl: sanitizeHttpUrl(m.imageUrl || ""),
          inStock: true,
          priceVerified: true,
          matchScore: Number(m.matchScore ?? m.score ?? 0.8),
          clipSimilarity: m.clipSimilarity,
          colorSimilarity: m.colorSimilarity,
          checkedAt: m.checkedAt || new Date().toISOString(),
          source: "server_live",
        }));
      serverUnavailable = directData.unavailableOffers || [];
      serverStatuses = directData.retailerStatuses || [];
    } else if (!forceRefresh && missingStores.length === 0 && (storedOffers.length > 0 || cachedCheckedStoreIds.size > 0)) {
      cacheHit = true;
    }

    // 4. Hybrid SBERT + Random Forest acceptance gate BEFORE final offer acceptance, caching, or DB writes
    const candidateVerifiedOffers = [
      ...storedOffers,
      ...serverOffers,
      ...backendVerifiedClientHints,
    ];

    // Deduplicate candidates per store before ML classification to avoid redundant inference
    const dedupBeforeMl = new Map();
    for (const c of candidateVerifiedOffers) {
      const sid = normalizeStoreId(c.storeId || c.storeName);
      if (!sid || !isValidRetailerProductUrl(c.url, sid) || !Number.isFinite(c.price) || c.price < 50) continue;
      const existing = dedupBeforeMl.get(sid);
      if (!existing || c.source === "current_verified" || c.source === "server_live") {
        dedupBeforeMl.set(sid, { ...c, storeId: sid, priceVerified: true });
      }
    }

    const dedupList = Array.from(dedupBeforeMl.values());
    const anchorForMl =
      verifiedCurrentPrice ||
      (dedupList.length > 0 ? Math.min(...dedupList.map((o) => o.price)) : effectiveRefPrice);

    const acceptedVerifiedOffers = [];
    if (dedupList.length > 0) {
      const scoredList = await withTimeout(
        Promise.all(
          dedupList.map(async (offer) => {
            try {
              const mlRes = await classifyProductMatch({
                titleA: identity.cleanedTitle || title,
                titleB: offer.matchedTitle || title,
                brandA: identity.brand || brand,
                brandB: identity.brand || brand,
                priceA: anchorForMl,
                priceB: offer.price,
              });
              return { offer, mlRes };
            } catch {
              return { offer, mlRes: null };
            }
          })
        ),
        8000,
        dedupList.map((offer) => ({ offer, mlRes: null }))
      );

      for (const { offer, mlRes } of scoredList) {
        if (mlRes) {
          offer.mlMatchConfidence = mlRes.confidence;
          offer.sbertSimilarity = mlRes.sbertSimilarity;
          offer.mlIsMatch = mlRes.isMatch;
          offer.shapExplanation = mlRes.shapContributions?.slice(0, 4) || [];
          offer.mlRuntime = mlRes.runtimeSource;
        }
        const isCurrentVerified = offer.source === "current_verified";
        const strictlyClipVerified = typeof offer.clipSimilarity === "number" && offer.clipSimilarity >= 0.87;
        if (!isCurrentVerified && !strictlyClipVerified && mlRes && mlRes.isMatch === false) {
          unverifiedOffers.push({
            storeId: offer.storeId,
            storeName: offer.storeName,
            matchedTitle: offer.matchedTitle,
            price: offer.price,
            url: offer.url,
            reason: `Rejected by hybrid SBERT + Random Forest classifier (confidence ${(mlRes.confidence * 100).toFixed(1)}% < threshold ${Math.round((mlRes.thresholdUsed || 0.5) * 100)}%)`,
          });
          continue;
        }
        acceptedVerifiedOffers.push(offer);
      }
    }

    // 5. Merge strictly verified, RF-accepted offers via buildCanonicalComparisonResult
    const allUnavailable = [...serverUnavailable, ...unavailableOffers];
    const allStatuses = [...serverStatuses, ...extraStatuses];

    const comparison = buildCanonicalComparisonResult({
      identity,
      currentSite,
      currentSiteId: normCurrentId,
      currentPrice: currentPriceVerified ? verifiedCurrentPrice : 0,
      currentPriceVerified,
      currentUrl: safeCurrentUrl,
      currentInStock: inStock,
      currentImageUrl: safeImageUrl,
      verifiedOffers: acceptedVerifiedOffers,
      unverifiedOffers,
      unavailableOffers: allUnavailable,
      retailerStatuses: allStatuses,
      freshnessWindowMs: CANONICAL_FRESHNESS_MS,
    });

    // 6. Persist ONLY backend-verified, RF-accepted offers + checked-store coverage into memory + Redis cache
    const checkedIdsNow = new Set([
      ...cachedCheckedStoreIds,
      ...targetRetailers.filter((id) => !missingStores.includes(id)),
      ...serverStatuses.map((s) => normalizeStoreId(s.storeId || s.storeName)).filter(Boolean),
      ...comparison.stores.map((s) => s.storeId),
    ]);

    const persistableOffers = comparison.stores.map((s) => ({
      storeId: s.storeId,
      storeName: s.storeName,
      matchedTitle: s.matchedTitle,
      price: s.price,
      url: s.url,
      imageUrl: s.imageUrl,
      priceVerified: true,
      matchScore: s.matchScore,
      sbertSimilarity: s.sbertSimilarity,
      mlMatchConfidence: s.mlMatchConfidence,
      shapExplanation: s.shapExplanation,
      checkedAt: s.checkedAt,
      source: s.source === "current_verified" ? "verified_page" : s.source,
    }));

    if (persistableOffers.length > 0) {
      mergeMemoryCanonicalOffers(canonicalId, persistableOffers);
    }
    if (checkedIdsNow.size > 0) {
      canonicalScanMeta.set(canonicalId, {
        ts: Date.now(),
        checkedStoreIds: Array.from(checkedIdsNow),
        retailerStatuses: comparison.retailerStatuses,
        unavailableOffers: comparison.unavailableStores,
      });
      cacheSet(
        redisKey,
        {
          canonicalId,
          offers: persistableOffers,
          checkedStoreIds: Array.from(checkedIdsNow),
          retailerStatuses: comparison.retailerStatuses,
          unavailableOffers: comparison.unavailableStores,
          completedScan: checkedIdsNow.size >= targetRetailers.length,
          updatedAt: comparison.verifiedAt,
        },
        600
      ).catch(() => {});
    }

    // 7. Persist ONLY verified offers to PostgreSQL & load genuine price history (generous cancellable timeout)
    let genuineHistory = [];
    try {
      await withTimeout(
        (async () => {
          const textEmb = await getTextEmbedding(identity.cleanedTitle || title).catch(() => null);
          if (comparison.stores.length > 0) {
            const saved = await upsertProductWithPrices({
              canonicalKey: canonicalId,
              title: identity.cleanedTitle || title,
              brand: identity.brand || brand,
              category: category || identity.category || "Shopping",
              imageUrl: safeImageUrl,
              textEmbedding: textEmb?.embedding || null,
              stores: comparison.stores.map((s) => ({
                storeId: s.storeId,
                storeName: s.storeName,
                matchedTitle: s.matchedTitle,
                price: s.price,
                url: s.url,
                inStock: true,
                priceVerified: true,
                matchScore: s.sbertSimilarity || s.matchScore || 0,
                mlMatchConfidence: s.mlMatchConfidence || 0,
                shapExplanation: s.shapExplanation || null,
              })),
              source: forceSnapshot || forceRefresh ? "manual_snapshot" : "live_lookup",
            });
            if (saved?.id) {
              dbProductId = saved.id;
              genuineHistory = await getGenuinePriceHistoryByProductId(saved.id, 60);
            }
          } else {
            const existingHist = await getGenuinePriceHistoryByTitle(title, brand, 60);
            dbProductId = existingHist.productId;
            genuineHistory = existingHist.history;
          }
        })(),
        6000,
        null
      );
    } catch (dbErr) {
      console.warn("[CanonicalCompare] Non-blocking DB step skipped:", dbErr instanceof Error ? dbErr.message : String(dbErr));
    }

    const historyPrices = genuineHistory.map((h) => h.price);
    const priceForecast = await predictFuturePrice(historyPrices).catch(() => null);
    const allTimeLow = genuineHistory.length > 0
      ? Math.min(...genuineHistory.map((h) => h.price), comparison.lowestPrice || Infinity)
      : comparison.lowestPrice;
    const allTimeHigh = genuineHistory.length > 0
      ? Math.max(...genuineHistory.map((h) => h.price), comparison.highestPrice || 0)
      : comparison.highestPrice;

    const currentOffer = normCurrentId ? comparison.stores.find((s) => s.storeId === normCurrentId) : null;
    const defaultProductSite = currentOffer || comparison.stores[comparison.stores.length - 1] || null;

    return {
      canonicalId,
      identity: comparison.identity,
      product: {
        id: dbProductId ? `pg-${dbProductId}` : `canon-${canonicalId.slice(0, 40)}`,
        dbId: dbProductId,
        canonicalId,
        title: identity.cleanedTitle || title,
        originalTitle: title,
        brand: identity.brand || brand,
        category: category || identity.category || "Shopping",
        image: safeImageUrl || comparison.stores[0]?.imageUrl || "",
        currentPrice: currentOffer ? currentOffer.price : comparison.highestPrice,
        siteId: normCurrentId || (defaultProductSite ? defaultProductSite.storeId : "store"),
        siteName: currentSite || (defaultProductSite ? defaultProductSite.storeName : "Indian Stores"),
        url: safeCurrentUrl || comparison.lowestStoreUrl || "",
      },
      stores: comparison.stores,
      unverifiedOffers: comparison.unverifiedOffers,
      unavailableStores: comparison.unavailableStores,
      retailerStatuses: comparison.retailerStatuses,
      checkedStores: comparison.checkedStores,
      failedStores: comparison.failedStores,
      partialCoverage: comparison.partialCoverage,
      allChecked: comparison.allChecked,
      lowestPrice: comparison.lowestPrice,
      lowestStore: comparison.lowestStore,
      lowestStoreId: comparison.lowestStoreId,
      lowestStoreUrl: comparison.lowestStoreUrl,
      highestPrice: comparison.highestPrice,
      averagePrice: comparison.averagePrice,
      potentialSavings: comparison.potentialSavings,
      savingsPercent: comparison.savingsPercent,
      isCurrentBest: comparison.isCurrentBest,
      hasCheaperElsewhere: comparison.hasCheaperElsewhere,
      verdictType: comparison.verdictType,
      verdictHeadline: comparison.verdictHeadline,
      verdictSubtext: comparison.verdictSubtext,
      verifiedAt: comparison.verifiedAt,
      cacheHit,
      rfThresholdUsed: getValidatedRfThreshold(),
      history: genuineHistory,
      genuineHistoryCount: genuineHistory.length,
      priceForecast,
      allTimeLow: Number.isFinite(allTimeLow) ? allTimeLow : comparison.lowestPrice,
      allTimeHigh: Number.isFinite(allTimeHigh) ? allTimeHigh : comparison.highestPrice,
      isLiveDirectPages: true,
    };
  }

  // Unified canonical comparison endpoint used by BOTH Chrome extension and website
  app.post("/api/canonical-compare", async (req, res) => {
    try {
      const body = req.body || {};
      const title = String(body.title || body.productTitle || "").trim().slice(0, 260);
      const brand = String(body.brand || "").trim().slice(0, 80);
      const category = String(body.category || "").trim().slice(0, 80);
      const currentSite = String(body.currentSite || "").trim().slice(0, 80);
      const currentSiteId = String(body.currentSiteId || "").trim().slice(0, 60);
      const currentPrice = parseINRNumber(body.currentPrice);
      const referencePrice = parseINRNumber(body.referencePrice);
      const currentUrl = String(body.currentUrl || body.url || "").trim().slice(0, 1200);
      const imageUrl = String(body.imageUrl || body.image || "").trim().slice(0, 1200);
      const inStock = body.inStock !== false;
      const forceRefresh = Boolean(body.forceRefresh || body.forceSnapshot);
      const skipServerLiveFetch = Boolean(body.skipServerLiveFetch);

      if (title.length < 3) {
        res.status(400).json({ error: "Please provide a product title to compare." });
        return;
      }

      const result = await runUnifiedCanonicalComparison({
        title,
        brand,
        category,
        currentSite,
        currentSiteId,
        currentPrice,
        currentUrl,
        imageUrl,
        inStock,
        referencePrice,
        browserDiscoveredOffers: Array.isArray(body.browserDiscoveredOffers) ? body.browserDiscoveredOffers : [],
        browserUnavailableOffers: Array.isArray(body.browserUnavailableOffers) ? body.browserUnavailableOffers : [],
        browserStatuses: Array.isArray(body.browserStatuses) ? body.browserStatuses : [],
        forceRefresh,
        forceSnapshot: Boolean(body.forceSnapshot),
        skipServerLiveFetch,
      });

      res.json(result);
    } catch (err) {
      console.error("[CanonicalCompare] Error:", err);
      res.status(500).json({ error: "Could not complete canonical product comparison right now." });
    }
  });

  app.post("/api/compare-product", async (req, res) => {
    try {
      const body = req.body || {};
      const title = String(body.title || "").trim().slice(0, 260);
      const brand = String(body.brand || "").trim().slice(0, 80);
      const category = String(body.category || "").trim().slice(0, 80);
      const referencePrice = parseINRNumber(body.referencePrice);
      const forceRefresh = Boolean(body.forceRefresh || body.forceSnapshot);
      if (title.length < 3) {
        res.status(400).json({ error: "Please provide a product title to compare." });
        return;
      }

      const payload = await runUnifiedCanonicalComparison({
        title,
        brand,
        category,
        currentSite: String(body.currentSite || "").trim().slice(0, 80),
        currentSiteId: String(body.currentSiteId || "").trim().slice(0, 60),
        currentPrice: parseINRNumber(body.currentPrice),
        currentUrl: String(body.currentUrl || "").trim().slice(0, 1200),
        imageUrl: String(body.imageUrl || "").trim().slice(0, 1200),
        referencePrice,
        forceRefresh,
        forceSnapshot: Boolean(body.forceSnapshot),
      });

      res.json(payload);
    } catch (err) {
      console.error("[CompareProduct] Error:", err);
      res.status(500).json({ error: "Could not fetch live individual product pages right now." });
    }
  });

  // ---- ML, Explainable AI (SHAP) & pgvector Similarity Endpoints ----
  app.post("/api/ml/match", async (req, res) => {
    try {
      const { titleA = "", titleB = "", brandA = "", brandB = "", priceA = 0, priceB = 0 } = req.body || {};
      if (String(titleA).trim().length < 2 || String(titleB).trim().length < 2) {
        res.status(400).json({ error: "Please provide both titleA and titleB to evaluate match." });
        return;
      }
      const result = await classifyProductMatch({
        titleA: String(titleA).trim().slice(0, 300),
        titleB: String(titleB).trim().slice(0, 300),
        brandA: String(brandA || "").trim().slice(0, 80),
        brandB: String(brandB || "").trim().slice(0, 80),
        priceA: Number(priceA || 0),
        priceB: Number(priceB || 0),
      });
      res.json(result);
    } catch (err) {
      console.error("[ML Match] Error:", err);
      res.status(500).json({ error: "Could not run product match classification." });
    }
  });

  app.post("/api/ml/predict-price", async (req, res) => {
    try {
      const { historyPrices = [], targetMonth = null } = req.body || {};
      if (!Array.isArray(historyPrices)) {
        res.status(400).json({ error: "historyPrices must be an array of genuine INR price numbers." });
        return;
      }
      const result = await predictFuturePrice(
        historyPrices.map((p) => Number(p)),
        targetMonth ? Number(targetMonth) : null
      );
      res.json(result);
    } catch (err) {
      console.error("[ML PredictPrice] Error:", err);
      res.status(500).json({ error: "Could not compute price forecast." });
    }
  });

  app.post("/api/ml/similar", async (req, res) => {
    try {
      const query = String(req.body?.query || "").trim().slice(0, 260);
      const limit = Math.min(12, Math.max(1, Number(req.body?.limit || 6)));
      if (query.length < 2) {
        res.status(400).json({ error: "Please enter a product query for pgvector similarity search." });
        return;
      }
      const emb = await getTextEmbedding(query);
      if (!emb?.embedding) {
        res.json({ query, results: [], embeddingModel: null });
        return;
      }
      const results = await findSimilarProductsByTextVector(emb.embedding, limit);
      res.json({
        query,
        embeddingModel: emb.model,
        dimensions: emb.dimensions,
        runtimeSource: emb.runtimeSource,
        results,
      });
    } catch (err) {
      console.error("[ML Similar] Error:", err);
      res.status(500).json({ error: "Could not execute pgvector similarity search." });
    }
  });

  app.post("/api/ml/similar-image", async (req, res) => {
    try {
      const imageBase64 = String(req.body?.imageBase64 || "").trim();
      const mimeType = String(req.body?.mimeType || "image/jpeg").trim();
      const limit = Math.min(12, Math.max(1, Number(req.body?.limit || 6)));
      if (imageBase64.length < 16 || imageBase64.length > 7e6) {
        res.status(400).json({ error: "Please provide a valid base64 product image (under 5 MB)." });
        return;
      }
      const emb = await getImageEmbedding(imageBase64, mimeType);
      if (!emb?.embedding) {
        res.status(503).json({ error: "Could not compute CLIP image embedding right now." });
        return;
      }
      const results = await findSimilarProductsByImageVector(emb.embedding, limit);
      res.json({
        embeddingModel: emb.model,
        dimensions: emb.dimensions,
        runtimeSource: emb.runtimeSource,
        results,
      });
    } catch (err) {
      console.error("[ML SimilarImage] Error:", err);
      res.status(500).json({ error: "Could not execute CLIP visual similarity search." });
    }
  });

  app.post("/api/ml/verify-visual-match", async (req, res) => {
    try {
      const body = req.body || {};
      const sourceImageUrl = String(body.sourceImageUrl || "").trim();
      const sourceImageBase64 = String(body.sourceImageBase64 || "").trim();
      const sourceMimeType = String(body.sourceMimeType || "image/jpeg").trim();
      const mode = body.mode === "strict" ? "strict" : "guard";
      const rawCandidates = Array.isArray(body.candidates) ? body.candidates.slice(0, 8) : [];
      if ((!sourceImageUrl && !sourceImageBase64) || rawCandidates.length === 0) {
        res.status(400).json({ error: "Please provide sourceImageUrl (or sourceImageBase64) and at least one candidate image." });
        return;
      }
      const verification = await verifyVisualProductCandidates({
        sourceImageUrl,
        sourceImageBase64,
        sourceMimeType,
        candidates: rawCandidates.map((c, idx) => ({
          id: String(c?.id ?? idx),
          imageUrl: String(c?.imageUrl || "").trim(),
          title: String(c?.title || "").trim().slice(0, 200),
        })),
        fetchImageFn: fetchSafeRemoteImage,
        mode,
      });
      res.json(verification);
    } catch (err) {
      console.error("[ML VerifyVisualMatch] Error:", err);
      res.status(500).json({ error: "Could not verify visual product similarity right now." });
    }
  });

  app.get("/api/ml/evaluation", async (_req, res) => {
    try {
      const metrics = await getMlEvaluationMetrics();
      const catalogStats = await getRecentCatalogStats().catch(() => ({
        trackedProducts: 0,
        genuineSnapshots: 0,
        storedEmbeddings: 0,
      }));
      try {
        await saveMlEvaluationRun({
          modelSuite: metrics.modelSuite,
          runtimeSource: metrics.runtimeSource,
          datasetSamples: metrics.randomForest.datasetSamples,
          rfAccuracy: metrics.randomForest.accuracy,
          rfPrecision: metrics.randomForest.precision,
          rfRecall: metrics.randomForest.recall,
          rfF1: metrics.randomForest.f1Score,
          confusionMatrix: metrics.randomForest.confusionMatrix,
          xgbMae: metrics.xgboost.maeInr,
          xgbRmse: metrics.xgboost.rmseInr,
          xgbR2: metrics.xgboost.r2Score,
          featureImportance: {
            randomForest: metrics.randomForest.featureImportance,
            xgboost: metrics.xgboost.featureImportance,
          },
        });
      } catch {
        // Non-blocking audit persistence
      }
      res.json({
        ...metrics,
        catalogStats,
        cacheStats: getCacheStats(),
      });
    } catch (err) {
      console.error("[ML Evaluation] Error:", err);
      res.status(500).json({ error: "Could not compute ML evaluation metrics." });
    }
  });

  // ---- Authenticated PostgreSQL Watchlists, Automated Tracker & Real-Time Alerts ----
  app.get("/api/watchlist", requireAuth, async (req, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user.uid, req.user.email, req.user.name);
      if (!dbUser) {
        res.status(503).json({ error: "Database is temporarily unavailable." });
        return;
      }
      const items = await getUserWatchlists(dbUser.id);
      res.json({ items, emailConfigured: isEmailConfigured() });
    } catch (err) {
      console.error("[Watchlist GET] Error:", err);
      res.status(500).json({ error: "Could not load your saved watchlist." });
    }
  });

  app.post("/api/watchlist", requireAuth, async (req, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user.uid, req.user.email, req.user.name);
      if (!dbUser) {
        res.status(503).json({ error: "Database is temporarily unavailable." });
        return;
      }
      const body = req.body || {};
      const title = String(body.title || "").trim();
      const targetPriceInr = parseINRNumber(body.targetPriceInr ?? body.targetPrice);
      const lowestPriceInr = parseINRNumber(body.lowestPriceInr ?? body.lowestPrice);
      const currentPriceInr = parseINRNumber(body.currentPriceInr ?? body.currentPrice) || lowestPriceInr;
      if (title.length < 2 || targetPriceInr < 1) {
        res.status(400).json({ error: "Valid product title and target INR price are required." });
        return;
      }
      const saved = await upsertUserWatchlist({
        userId: dbUser.id,
        title,
        brand: String(body.brand || "").trim(),
        targetPriceInr,
        currentPriceInr: currentPriceInr || targetPriceInr,
        lowestPriceInr: lowestPriceInr || currentPriceInr || targetPriceInr,
        lowestStore: String(body.lowestStore || "").trim(),
        productUrl: sanitizeHttpUrl(body.productUrl || body.url || ""),
        notifyEmail: String(body.notifyEmail || req.user.email || "").trim(),
        emailEnabled: body.emailEnabled !== undefined ? Boolean(body.emailEnabled) : true,
        browserNotifyEnabled: body.browserNotifyEnabled !== undefined ? Boolean(body.browserNotifyEnabled) : true,
      });
      res.json({ item: saved });
    } catch (err) {
      console.error("[Watchlist POST] Error:", err);
      res.status(500).json({ error: "Could not save watchlist alert." });
    }
  });

  app.patch("/api/watchlist/:id", requireAuth, async (req, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user.uid, req.user.email, req.user.name);
      const id = Number(req.params.id);
      if (!dbUser || !Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "Invalid watchlist ID." });
        return;
      }
      const body = req.body || {};
      const updated = await updateUserWatchlistTarget(dbUser.id, id, {
        targetPriceInr: body.targetPriceInr !== undefined ? parseINRNumber(body.targetPriceInr) : undefined,
        emailEnabled: body.emailEnabled !== undefined ? Boolean(body.emailEnabled) : undefined,
        browserNotifyEnabled: body.browserNotifyEnabled !== undefined ? Boolean(body.browserNotifyEnabled) : undefined,
        notifyEmail: body.notifyEmail !== undefined ? String(body.notifyEmail).trim() : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: "Watchlist item not found." });
        return;
      }
      res.json({ item: updated });
    } catch (err) {
      console.error("[Watchlist PATCH] Error:", err);
      res.status(500).json({ error: "Could not update watchlist item." });
    }
  });

  app.delete("/api/watchlist/:id", requireAuth, async (req, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user.uid, req.user.email, req.user.name);
      const id = Number(req.params.id);
      if (!dbUser || !Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "Invalid watchlist ID." });
        return;
      }
      const ok = await deleteUserWatchlist(dbUser.id, id);
      if (!ok) {
        res.status(404).json({ error: "Watchlist item not found." });
        return;
      }
      res.json({ deleted: true, id });
    } catch (err) {
      console.error("[Watchlist DELETE] Error:", err);
      res.status(500).json({ error: "Could not delete watchlist item." });
    }
  });

  app.get("/api/alerts", requireAuth, async (req, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user.uid, req.user.email, req.user.name);
      if (!dbUser) {
        res.status(503).json({ error: "Database is temporarily unavailable." });
        return;
      }
      const alerts = await getUserAlertNotifications(dbUser.id, 30);
      res.json({ alerts, emailConfigured: isEmailConfigured() });
    } catch (err) {
      console.error("[Alerts GET] Error:", err);
      res.status(500).json({ error: "Could not load alert notifications." });
    }
  });

  app.post("/api/tracker/run", requireAuth, async (req, res) => {
    try {
      const dbUser = await getOrCreateUser(req.user.uid, req.user.email, req.user.name);
      if (!dbUser) {
        res.status(503).json({ error: "Database is temporarily unavailable." });
        return;
      }
      const summary = await runAutomatedPriceTrackingCycle(fetchDirectIndianStoreMatches, {
        userIdFilter: dbUser.id,
        source: "manual_tracker",
      });
      const updatedItems = await getUserWatchlists(dbUser.id);
      res.json({ summary, items: updatedItems });
    } catch (err) {
      console.error("[Tracker RUN] Error:", err);
      res.status(500).json({ error: "Could not refresh tracked prices right now." });
    }
  });

    if (process.env.VERCEL) {
    return app;
  }
  startScheduledPriceTracker(fetchDirectIndianStoreMatches);
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log("NetCheapest India server running on http://localhost:3000");
    warmUpMlPipeline()
      .then((st) => {
        console.log(
          `[ML WarmUp] state=${st.state} duration=${st.durationMs}ms rfThreshold=${st.validatedRfThreshold}`
        );
      })
      .catch((err) => {
        console.warn("[ML WarmUp] Non-blocking warm-up warning:", err instanceof Error ? err.message : String(err));
      });
  });
}
if (!process.env.VERCEL) {
  startServer();
}
