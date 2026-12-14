import "dotenv/config";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import swaggerUi from "swagger-ui-express";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { createServer as createViteServer } from "vite";
import { openApiSpec } from "./src/openapi.js";
import { cacheGet, cacheSet, getCacheStats } from "./src/services/cache.js";
import {
  checkMlServiceHealth,
  classifyProductMatch,
  getImageEmbedding,
  getMlEvaluationMetrics,
  getTextEmbedding,
  predictFuturePrice,
  verifyVisualProductCandidates,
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
  const normTitle = params.cleanTitle.toLowerCase().replace(/\s+/g, " ").trim();
  const normSite = params.currentSite.toLowerCase().trim();
  return `${normTitle}|${normSite}|${params.currentPrice}|${imgDigest}`;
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
async function tryGroundedVisualComparison(ai, userParts) {
  if (Date.now() < groundingCooldownUntil) {
    return { response: null, groundingRateLimited: true };
  }
  try {
    const timeoutPromise = new Promise((resolve) => {
      setTimeout(() => resolve(null), 8500);
    });
    const genPromise = ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: [
        {
          role: "user",
          parts: userParts
        }
      ],
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }
      }
    });
    const response = await Promise.race([genPromise, timeoutPromise]);
    if (!response) {
      return { response: null, groundingRateLimited: false };
    }
    return { response, groundingRateLimited: false };
  } catch (err) {
    if (isQuotaOrRateLimitError(err)) {
      groundingCooldownUntil = Date.now() + GROUNDING_COOLDOWN_MS;
      return { response: null, groundingRateLimited: true };
    }
    if (isTransientUpstreamError(err)) {
      return { response: null, groundingRateLimited: false };
    }
    throw normalizeUpstreamGeminiError(err);
  }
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
    { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, delayBeforeMs: 0 },
    { model: "gemini-3.5-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, delayBeforeMs: 600 }
  ];
  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    if (attempt.delayBeforeMs > 0) await sleep(attempt.delayBeforeMs);
    try {
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: [{ role: "user", parts }],
        config: {
          responseMimeType: "application/json",
          thinkingConfig: { thinkingLevel: attempt.thinkingLevel }
        }
      });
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
const LIVE_STORE_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept-Language": "en-IN,en;q=0.9"
};
const MATCH_STOPWORDS = /* @__PURE__ */ new Set([
  "with", "for", "and", "the", "from", "pack", "india", "indian", "online", "price",
  "original", "genuine", "latest", "new", "best", "buy", "upto", "compatible",
  "men", "mens", "women", "womens", "unisex", "boys", "girls", "kids", "kid",
  "boy", "girl", "ladies", "lady", "female", "male", "baby", "babies", "toddler",
  "toddlers", "infant", "ideal", "gift", "gifts", "month", "months", "year", "years",
  "cm", "mm", "pcs", "piece", "pieces", "size", "color", "colour", "label", "brand",
  "collection", "style", "stylish", "trendy", "fashion", "fashionable", "designer",
  "fancy", "luxury", "elegant", "classy", "beautiful", "gorgeous", "modern",
  "casual", "formal", "festive", "party", "partywear", "wedding", "bridal", "evening",
  "daily", "everyday", "office", "college", "travel", "regular", "wear", "occasion",
  "hand", "shoulder", "crossbody", "chain", "strap", "straps", "detachable",
  "adjustable", "removable", "convertible", "spacious", "compact", "flap", "zip",
  "zipper", "zippered", "pocket", "pockets", "compartment", "compartments", "closure",
  "clasp", "buckle", "lock", "material", "faux", "vegan", "matte", "glossy", "shiny",
  "shimmer", "sparkle", "metallic", "textured", "printed", "solid", "plain", "embossed",
  "embroidered", "beaded", "satin", "silk", "jute", "canvas", "nylon", "denim", "wool",
  "linen", "rayon", "chiffon", "georgette", "viscose", "premium", "comfort",
  "comfortable", "lightweight", "breathable", "support",
  "black", "white", "blue", "red", "green", "pink", "grey", "gray", "silver", "gold",
  "golden", "champagne", "beige", "brown", "navy", "olive", "yellow", "orange",
  "purple", "maroon", "burgundy", "cream", "ivory", "peach", "teal", "tan",
  "lavender", "rosegold", "multicolor", "multi",
  "soft", "pu", "ball", "certified", "aluminium", "aluminum", "titanium", "mah",
  "leather", "cotton", "polyester", "synthetic", "mesh", "rubber", "magnetic",
  "portable", "fast", "charging", "slim", "durable", "edition", "cute", "super",
  "huggable", "washable", "quality", "plush", "stuffed", "plushie", "cuddly",
  "lovable", "adorable", "extra"
]);
const SERVER_GENERIC_CATEGORY_WORDS = /* @__PURE__ */ new Set([
  "shoe", "shoes", "running", "sports", "sport", "walking", "casual", "sneaker", "sneakers",
  "sandal", "sandals", "slipper", "slippers", "boot", "boots", "footwear", "training", "gym",
  "heel", "heels", "flat", "flats", "wedge", "wedges", "loafer", "loafers", "mule", "mules",
  "moccasin", "oxford", "derby", "clog", "clogs", "flipflop", "flipflops", "chappal", "jutti",
  "mojari", "kolhapuri",
  "shirt", "tshirt", "kurta", "kurti", "dress", "saree", "jeans", "trouser", "trousers",
  "jacket", "hoodie", "top", "skirt", "palazzo", "anarkali", "ethnic", "clothing",
  "lehenga", "blouse", "gown", "jumpsuit", "romper", "shrug", "cardigan", "sweater",
  "sweatshirt", "blazer", "coat", "tunic", "camisole", "legging", "leggings", "jegging",
  "jeggings", "short", "shorts", "trackpant", "trackpants", "jogger", "joggers", "pyjama",
  "pajama", "nightwear", "lingerie", "innerwear", "activewear", "swimwear",
  "headphone", "headphones", "earphone", "earphones", "earbuds", "earbud", "wireless", "bluetooth", "over", "ear",
  "speaker", "watch", "smartwatch", "phone", "smartphone", "mobile", "laptop", "tablet",
  "charger", "powerbank", "power", "bank", "cable",
  "bag", "bags", "backpack", "backpacks", "wallet", "wallets", "clutch", "clutches",
  "purse", "purses", "handbag", "handbags", "sling", "slingbag", "tote", "satchel",
  "potli", "wristlet", "pouch", "pouches", "messenger", "duffel", "duffle", "luggage",
  "suitcase", "trolley", "briefcase", "shoulderbag", "cardholder", "organizer",
  "belt", "belts", "sunglasses", "eyewear", "goggles", "cap", "caps", "hat", "hats",
  "scarf", "stole", "shawl", "dupatta", "gloves", "socks", "umbrella",
  "earring", "earrings", "necklace", "necklaces", "bracelet", "bracelets", "bangle", "bangles",
  "pendant", "anklet", "mangalsutra", "choker", "brooch", "jewellery", "jewelry",
  "serum", "cream", "lotion", "sunscreen", "cleanser", "shampoo", "perfume", "lipstick",
  "toy", "toys", "doll", "dolls", "play", "game", "games", "item", "product", "animal", "animals",
  "box", "case", "cover", "holder", "stand", "bottle", "flask", "mug", "cup", "tumbler", "container", "jar"
]);
const SERVER_DISTINCT_LINE_WORDS = /* @__PURE__ */ new Set([
  "pro", "plus", "ultra", "max", "mini", "lite", "se", "fe", "xl", "xxl", "neo", "edge", "prime",
  "sb", "alleyoop", "dunk", "blazer", "pegasus", "court", "revolution", "downshifter", "vomero",
  "metcon", "jordan", "cortez", "waffle", "killshot", "huarache", "vapor", "zoom", "nitro",
  "terminator", "quest", "structure", "winflo", "invincible", "infinity", "promina", "gamma",
  "ebernon", "royale", "vision", "legacy", "defy", "renew", "initiator", "monarch", "tanjun",
  "presto", "airmax", "vapormax", "superstar", "stan", "samba", "gazelle", "ultraboost", "nmd",
  "suede", "rsx", "palermo", "speedcat", "caven", "smash", "carina", "classic", "club",
  "quilted", "potli", "velvet", "sequin", "sequined", "glitter", "pearl", "leaf", "scarf", "handle",
  "wooden", "wood", "mdf", "plastic", "metal", "sorter", "stacking", "puzzle", "reversible",
  "blocks", "block", "wheels", "wheel", "push", "pull", "rattle", "musical", "remote",
  "teether", "ruler", "montessori", "tower", "car", "truck", "train", "plane", "teddy", "bear",
  "octopus", "unicorn", "elephant", "bunny", "rabbit", "dinosaur", "dino", "dog", "puppy",
  "cat", "kitty", "panda", "penguin", "shark", "whale", "monkey", "lion", "tiger", "duck",
  "frog", "giraffe", "dolphin", "turtle", "horse", "fox", "owl", "avocado", "peas", "pod",
  "alligator", "pillow", "blanket", "ring", "rings", "abacus", "board"
]);
const SERVER_PLURAL_NORM = {
  toys: "toy", dolls: "doll", shoes: "shoe", sneakers: "sneaker", sandals: "sandal",
  slippers: "slipper", boots: "boot", heels: "heel", flats: "flat", loafers: "loafer",
  shirts: "shirt", tshirts: "tshirt", kurtas: "kurta", kurtis: "kurti", dresses: "dress",
  sarees: "saree", jackets: "jacket", hoodies: "hoodie", trousers: "trouser",
  headphones: "headphone", earphones: "earphone", earbuds: "earbud", speakers: "speaker",
  watches: "watch", phones: "phone", laptops: "laptop", bags: "bag", backpacks: "backpack",
  clutches: "clutch", purses: "purse", handbags: "handbag", wallets: "wallet", pouches: "pouch",
  earrings: "earring", necklaces: "necklace", bracelets: "bracelet", bangles: "bangle",
  belts: "belt", caps: "cap", hats: "hat", serums: "serum", creams: "cream",
  animals: "animal", levis: "levi", mens: "men", womens: "women"
};
const SERVER_COLOR_ALIAS_MAP = {
  black: "black", jetblack: "black", onyx: "black", charcoal: "black", obsidian: "black",
  white: "white", ivory: "white", offwhite: "white", cream: "white",
  gold: "gold", golden: "gold", champagne: "gold", rosegold: "gold", bronze: "gold", copper: "gold",
  silver: "silver", chrome: "silver", platinum: "silver",
  brown: "brown", tan: "brown", camel: "brown", coffee: "brown", chocolate: "brown", khaki: "brown", beige: "brown", taupe: "brown",
  red: "red", maroon: "red", burgundy: "red", wine: "red", crimson: "red", cherry: "red",
  pink: "pink", rose: "pink", blush: "pink", magenta: "pink", fuchsia: "pink", peach: "pink", coral: "pink",
  blue: "blue", navy: "blue", indigo: "blue", cobalt: "blue", turquoise: "blue", teal: "blue", cyan: "blue",
  green: "green", olive: "green", emerald: "green", mint: "green", sage: "green", lime: "green",
  yellow: "yellow", mustard: "yellow", lemon: "yellow",
  orange: "orange", rust: "orange", terracotta: "orange",
  purple: "purple", violet: "purple", lavender: "purple", lilac: "purple", plum: "purple",
  grey: "grey", gray: "grey", slate: "grey", ash: "grey"
};
const VISUAL_FASHION_CATEGORY_RE = /\b(clutch|clutches|purse|purses|handbag|handbags|bag|bags|sling|tote|potli|wallet|pouch|dress|saree|kurta|kurti|lehenga|shirt|tshirt|top|jacket|jeans|shoe|sneaker|heel|sandal|loafer|earring|necklace|bracelet|bangle|jewellery|jewelry|scarf|dupatta|lipstick|mascara|eyeliner|kajal|nail|polish)\b/i;

function extractServerColorGroups(text) {
  const norm = normalizeBrandAndAccents(text)
    .replace(/\brose\s+gold\b/g, "rosegold")
    .replace(/\boff[\s-]+white\b/g, "offwhite")
    .replace(/\bjet[\s-]+black\b/g, "jetblack")
    .replace(/[^a-z0-9\s]/g, " ");
  const words = norm.split(/\s+/).filter(Boolean);
  const groups = new Set();
  for (const w of words) {
    if (SERVER_COLOR_ALIAS_MAP[w]) groups.add(SERVER_COLOR_ALIAS_MAP[w]);
  }
  return groups;
}

function hasConflictingServerColor(targetQuery, candidateTitle) {
  return hasCanonicalConflictingColor(targetQuery, candidateTitle);
}

function decodeBasicHtmlEntities(text) {
  return String(text || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : " ";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : " ";
    })
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}
function normalizeBrandAndAccents(text) {
  return decodeBasicHtmlEntities(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/\b([a-z])['’]([a-z]{2,})\b/g, "$1$2");
}
function extractMatchTokens(text) {
  const raw = normalizeBrandAndAccents(text)
    .replace(/(\d+(?:\.\d+)?)\s+(gb|tb|mb|ml|gm|g|kg|oz|cm|mm|hz|w|mah|inch)\b/gi, "$1$2")
    .replace(/(\d+)\.(\d+)(ml|gm|g|kg|oz|cm|mm|inch)\b/gi, "$1$2$3")
    .replace(/[()|]+/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .map((tok) => SERVER_PLURAL_NORM[tok] || tok)
    .filter((tok) => tok.length >= 2 && !MATCH_STOPWORDS.has(tok));
  return Array.from(new Set(raw));
}
function hasSpecificServerModelToken(text, brandHint = "") {
  return hasCanonicalSpecificModelToken(text, brandHint);
}
function isOptionalVolumeOrWeightToken(tok) {
  return /^\d+(?:ml|gm|g|oz|cm|mm|inch)$/i.test(tok);
}
function scoreProductTitleMatch(targetQuery, candidateTitle) {
  return scoreCanonicalProductMatch(targetQuery, candidateTitle);
}
function enrichServerFlipkartTitleWithSlugBrand(title, urlPath) {
  if (!title || !urlPath) return title || "";
  const slugMatch = String(urlPath).match(/^(?:https?:\/\/[^/]+)?\/([^/?#]+)\/p\/itm/i);
  if (!slugMatch) return title;
  const slugWords = slugMatch[1].toLowerCase().split("-").filter((w) => w.length >= 2);
  const titleWords = normalizeBrandAndAccents(title).replace(/[^a-z0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!slugWords.length || !titleWords.length) return title;
  const idx = slugWords.indexOf(titleWords[0]);
  if (idx > 0 && idx <= 3) {
    const leadingBrandWords = slugWords.slice(0, idx).filter((w) => !titleWords.includes(w));
    if (leadingBrandWords.length > 0) {
      return `${leadingBrandWords.join(" ").toUpperCase()} ${title}`;
    }
  }
  return title;
}
function buildServerBrandCategoryFallback(targetTitle, brandHint) {
  const tokens = extractMatchTokens(targetTitle);
  if (tokens.length === 0) return "";
  const specific = tokens.slice(1).filter((tok) => !SERVER_GENERIC_CATEGORY_WORDS.has(tok) && !isOptionalVolumeOrWeightToken(tok) && (tok.length >= 3 || /\d/.test(tok)));
  let brandWords = [];
  if (brandHint && typeof brandHint === "string" && brandHint.trim().length >= 2) {
    brandWords = normalizeBrandAndAccents(brandHint).replace(/[^a-z0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 3);
  } else {
    brandWords = [tokens[0]];
    if (tokens.length >= 3 && specific.length >= 2 && tokens[1] === specific[0]) {
      brandWords.push(tokens[1]);
    }
  }
  const brandPhrase = brandWords.join(" ");
  const lower = String(targetTitle || "").toLowerCase();
  let catPhrase = "";
  if (/soft\s+toy|plush|stuffed/i.test(lower)) catPhrase = "soft toy";
  else if (/running\s+shoe/i.test(lower)) catPhrase = "running shoes";
  else if (/sneaker/i.test(lower)) catPhrase = "sneakers";
  else if (/power\s*bank/i.test(lower)) catPhrase = "power bank";
  else {
    const specSet = new Set(specific);
    const catTok = tokens.slice(brandWords.length).find((t) => !specSet.has(t));
    if (catTok) catPhrase = catTok;
  }
  return catPhrase ? `${brandPhrase} ${catPhrase}`.trim() : brandPhrase;
}
function normalizeCandidateImageUrl(rawUrl) {
  const s = decodeBasicHtmlEntities(String(rawUrl || "")).trim();
  if (!s) return "";
  if (s.startsWith("//")) return `https:${s}`;
  if (/^https?:\/\//i.test(s)) return s;
  return "";
}

async function fetchLiveFlipkartMatches(searchQuery, targetTitleForScore = searchQuery, brandFacet = "", options = {}) {
  try {
    const visualOnlyMode = Boolean(options?.visualOnlyMode);
    const maxReturn = visualOnlyMode ? 6 : 3;
    let url = `https://www.flipkart.com/search?q=${encodeURIComponent(searchQuery)}`;
    if (brandFacet && brandFacet.trim().length >= 2) {
      url += `&p%5B%5D=${encodeURIComponent(`facets.brand[]=${brandFacet.trim()}`)}`;
    }
    const res = await fetch(
      url,
      {
        signal: AbortSignal.timeout(5500),
        headers: LIVE_STORE_HEADERS
      }
    );
    if (!res.ok) return [];
    const html = await res.text();
    const cards = html.split('data-id="').slice(1, 46);
    const targetTokens = extractMatchTokens(targetTitleForScore);
    const targetBrand = targetTokens[0] || "";
    const results = [];
    for (const card of cards) {
      const chunk = card.slice(0, 7200);
      const linkM = chunk.match(/href="(\/[^"?]+\/p\/itm[a-zA-Z0-9]+[^"]*)"/);
      const titleM = chunk.match(/title="([^"]{8,220})"/) || chunk.match(/alt="([^"]{8,220})"/);
      const priceM = chunk.match(/(?:₹|&#8377;)([0-9]{1,3}(?:,[0-9]{2,3})+|\d{2,7})/);
      if (!linkM || !titleM || !priceM) continue;
      const imgM =
        chunk.match(/<img[^>]+src="(https:\/\/rukminim[0-9]\.flixcart\.com\/image\/[^"]+)"/i) ||
        chunk.match(/src="(https:\/\/[^"]+\.(?:jpeg|jpg|webp|png)[^"]*)"/i);
      const imageUrl = normalizeCandidateImageUrl(imgM ? imgM[1] : "");
      const cleanPath = decodeBasicHtmlEntities(linkM[1]).split("&")[0];
      const productTitle = enrichServerFlipkartTitleWithSlugBrand(decodeBasicHtmlEntities(titleM[1]), cleanPath);
      const priceINR = Number(priceM[1].replace(/,/g, ""));
      if (!Number.isFinite(priceINR) || priceINR < 50) continue;

      if (visualOnlyMode) {
        // Generic-title visual search: require same brand + thumbnail image so CLIP + color histogram decides strictly
        if (!imageUrl) continue;
        const candNorm = normalizeBrandAndAccents(productTitle);
        if (targetBrand && !candNorm.includes(targetBrand)) continue;
        results.push({
          storeName: "Flipkart",
          productTitle,
          priceINR,
          url: `https://www.flipkart.com${cleanPath}`,
          imageUrl,
          visualMatchNote: "Verified visually via CLIP + color similarity on Flipkart",
          matchConfidence: "exact",
          score: 0.75
        });
        continue;
      }

      const score = scoreProductTitleMatch(targetTitleForScore, productTitle);
      if (score < 0.62) continue;
      results.push({
        storeName: "Flipkart",
        productTitle,
        priceINR,
        url: `https://www.flipkart.com${cleanPath}`,
        imageUrl,
        visualMatchNote: "Live selling price fetched directly from Flipkart",
        matchConfidence: score >= 0.7 ? "exact" : "very_similar",
        score
      });
    }
    results.sort((a, b) => b.score - a.score || Number(a.priceINR) - Number(b.priceINR));
    return results.slice(0, maxReturn);
  } catch {
    return [];
  }
}
async function fetchLiveTataCliqMatches(searchQuery, targetTitleForScore = searchQuery) {
  try {
    const url = `https://searchbff.tatacliq.com/products/mpl/search?searchText=${encodeURIComponent(
      `${searchQuery}:relevance:inStockFlag:true`
    )}&isKeywordRedirect=false&isKeywordRedirectEnabled=true&channel=WEB&isMDE=true&isTextSearch=true&isFilter=false&qc=false&page=0&pageSize=12&typeID=all`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5e3),
      headers: LIVE_STORE_HEADERS
    });
    if (!res.ok) return [];
    const json = await res.json().catch(() => null);
    const items = Array.isArray(json?.searchresult) ? json.searchresult : [];
    const results = [];
    for (const item of items) {
      const productTitle = String(item?.productname || "").trim();
      const priceINR = Math.round(Number(item?.price?.sellingPrice?.doubleValue || 0));
      const webPath = String(item?.webURL || "").trim();
      if (!productTitle || priceINR < 50 || !webPath) continue;
      const score = scoreProductTitleMatch(targetTitleForScore, productTitle);
      if (score < 0.62) continue;
      const imageUrl = normalizeCandidateImageUrl(item?.imageURL || item?.galleryImagesList?.[0] || "");
      results.push({
        storeName: "Tata CLiQ",
        productTitle,
        priceINR,
        url: webPath.startsWith("http") ? webPath : `https://www.tatacliq.com${webPath}`,
        imageUrl,
        visualMatchNote: "Live selling price fetched directly from Tata CLiQ",
        matchConfidence: score >= 0.7 ? "exact" : "very_similar",
        score
      });
    }
    results.sort((a, b) => b.score - a.score || Number(a.priceINR) - Number(b.priceINR));
    return results.slice(0, 1);
  } catch {
    return [];
  }
}
async function fetchLiveAjioMatches(searchQuery, targetTitleForScore = searchQuery) {
  try {
    const url = `https://www.ajio.com/api/search?fields=SITE&currentPage=0&pageSize=12&format=json&query=${encodeURIComponent(
      `${searchQuery}:relevance`
    )}&text=${encodeURIComponent(searchQuery)}&platform=Desktop`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5e3),
      headers: {
        ...LIVE_STORE_HEADERS,
        Accept: "application/json",
        Referer: "https://www.ajio.com/"
      }
    });
    if (!res.ok) return [];
    const json = await res.json().catch(() => null);
    const items = Array.isArray(json?.products) ? json.products : [];
    const results = [];
    for (const item of items) {
      const brandName = String(item?.fnlColorVariantData?.brandName || "").trim();
      const rawName = String(item?.name || "").trim();
      const productTitle = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase().split(" ")[0])
        ? `${brandName} ${rawName}`
        : rawName;
      const priceINR = Math.round(Number(item?.price?.value || 0));
      const relUrl = String(item?.url || "").trim();
      if (!productTitle || priceINR < 50 || !relUrl) continue;
      const score = scoreProductTitleMatch(targetTitleForScore, productTitle);
      if (score < 0.62) continue;
      const imageUrl = normalizeCandidateImageUrl(
        item?.images?.[0]?.url || item?.fnlColorVariantData?.outfitPictureURL || ""
      );
      results.push({
        storeName: "Ajio",
        productTitle,
        priceINR,
        url: relUrl.startsWith("http") ? relUrl : `https://www.ajio.com${relUrl}`,
        imageUrl,
        visualMatchNote: "Live selling price fetched directly from Ajio",
        matchConfidence: score >= 0.7 ? "exact" : "very_similar",
        score
      });
    }
    results.sort((a, b) => b.score - a.score || Number(a.priceINR) - Number(b.priceINR));
    return results.slice(0, 1);
  } catch {
    return [];
  }
}
async function fetchLiveTiraMatches(searchQuery, targetTitleForScore = searchQuery) {
  try {
    const url = `https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q=${encodeURIComponent(searchQuery)}&page_size=10`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5e3),
      headers: {
        ...LIVE_STORE_HEADERS,
        Accept: "application/json",
        Referer: "https://www.tirabeauty.com/"
      }
    });
    if (!res.ok) return [];
    const json = await res.json().catch(() => null);
    const items = Array.isArray(json?.items) ? json.items : [];
    const results = [];
    for (const item of items) {
      const brandName = String(item?.brand?.name || "").trim();
      const rawName = String(item?.name || "").trim();
      const productTitle = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase().split(" ")[0])
        ? `${brandName} ${rawName}`
        : rawName;
      const priceINR = Math.round(Number(item?.price?.effective?.min || item?.price?.effective?.max || 0));
      const slug = String(item?.slug || "").trim();
      if (!productTitle || priceINR < 50 || !slug) continue;
      const score = scoreProductTitleMatch(targetTitleForScore, productTitle);
      if (score < 0.62) continue;
      const imageUrl = normalizeCandidateImageUrl(item?.medias?.[0]?.url || "");
      results.push({
        storeName: "Tira Beauty",
        productTitle,
        priceINR,
        url: `https://www.tirabeauty.com/product/${slug}`,
        imageUrl,
        visualMatchNote: "Live selling price fetched directly from Tira Beauty",
        matchConfidence: score >= 0.7 ? "exact" : "very_similar",
        score
      });
    }
    results.sort((a, b) => b.score - a.score || Number(a.priceINR) - Number(b.priceINR));
    return results.slice(0, 1);
  } catch {
    return [];
  }
}
async function fetchLiveCromaMatches(searchQuery, targetTitleForScore = searchQuery) {
  try {
    const url = `https://api.croma.com/searchservices/v1/search?currentPage=0&query=${encodeURIComponent(
      `${searchQuery}:relevance`
    )}&fields=FULL&channel=WEB&channelCode=400049`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5e3),
      headers: {
        ...LIVE_STORE_HEADERS,
        Accept: "application/json",
        Origin: "https://www.croma.com",
        Referer: "https://www.croma.com/"
      }
    });
    if (!res.ok) return [];
    const json = await res.json().catch(() => null);
    const items = Array.isArray(json?.products) ? json.products : [];
    const results = [];
    for (const item of items) {
      const productTitle = String(item?.name || "").trim();
      const priceINR = Math.round(Number(item?.price?.value || 0));
      const relUrl = String(item?.url || "").trim();
      if (!productTitle || priceINR < 50 || !relUrl) continue;
      const score = scoreProductTitleMatch(targetTitleForScore, productTitle);
      if (score < 0.62) continue;
      const imageUrl = normalizeCandidateImageUrl(item?.plpImage || "");
      results.push({
        storeName: "Croma",
        productTitle,
        priceINR,
        url: relUrl.startsWith("http") ? relUrl : `https://www.croma.com${relUrl}`,
        imageUrl,
        visualMatchNote: "Live selling price fetched directly from Croma",
        matchConfidence: score >= 0.7 ? "exact" : "very_similar",
        score
      });
    }
    results.sort((a, b) => b.score - a.score || Number(a.priceINR) - Number(b.priceINR));
    return results.slice(0, 1);
  } catch {
    return [];
  }
}
async function fetchLiveRelianceDigitalMatches(searchQuery, targetTitleForScore = searchQuery) {
  try {
    const url = `https://www.reliancedigital.in/ext/raven-api/catalog/v1.0/products?q=${encodeURIComponent(searchQuery)}&page_size=10`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5e3),
      headers: {
        ...LIVE_STORE_HEADERS,
        Accept: "application/json",
        Referer: "https://www.reliancedigital.in/"
      }
    });
    if (!res.ok) return [];
    const json = await res.json().catch(() => null);
    const items = Array.isArray(json?.items) ? json.items : [];
    const results = [];
    for (const item of items) {
      const brandName = String(item?.brand?.name || "").trim();
      const rawName = String(item?.name || "").trim();
      const productTitle = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase().split(" ")[0])
        ? `${brandName} ${rawName}`
        : rawName;
      const priceINR = Math.round(Number(item?.price?.effective?.min || item?.price?.effective?.max || 0));
      const slug = String(item?.slug || "").trim();
      if (!productTitle || priceINR < 50 || !slug) continue;
      const score = scoreProductTitleMatch(targetTitleForScore, productTitle);
      if (score < 0.62) continue;
      const imageUrl = normalizeCandidateImageUrl(item?.medias?.[0]?.url || "");
      results.push({
        storeName: "Reliance Digital",
        productTitle,
        priceINR,
        url: `https://www.reliancedigital.in/product/${slug}`,
        imageUrl,
        visualMatchNote: "Live selling price fetched directly from Reliance Digital",
        matchConfidence: score >= 0.7 ? "exact" : "very_similar",
        score
      });
    }
    results.sort((a, b) => b.score - a.score || Number(a.priceINR) - Number(b.priceINR));
    return results.slice(0, 1);
  } catch {
    return [];
  }
}
function inferBrandAndRest(query, brandHint = "") {
  const tokens = extractMatchTokens(query);
  let brandWords = [];
  if (brandHint && typeof brandHint === "string" && brandHint.trim().length >= 2) {
    brandWords = normalizeBrandAndAccents(brandHint).replace(/[^a-z0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 3);
  } else if (tokens.length > 0) {
    brandWords = [tokens[0]];
  }
  const brandSet = new Set(brandWords);
  const restTokens = tokens.filter((t) => !brandSet.has(t));
  return {
    brandPhrase: brandWords.join(" ").trim(),
    restQuery: restTokens.slice(0, 5).join(" ").trim()
  };
}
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
  const hasSpecific = trimmed.length >= 3 && hasSpecificServerModelToken(trimmed, brandHint);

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
function isPrivateOrReservedIp(ip) {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::" || lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("::ffff:127.") || lower.startsWith("::ffff:10.") || lower.startsWith("::ffff:192.168.") || lower.startsWith("::ffff:169.254.")) {
      return true;
    }
    return false;
  }
  return true;
}
async function validateExternalImageUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Please enter a valid HTTPS image URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS product image URLs are supported.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Image URLs with embedded credentials are not allowed.");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new Error("Only standard HTTPS image URLs are allowed.");
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host === "metadata.google.internal" || net.isIP(host) !== 0) {
    throw new Error("That image host is not permitted.");
  }
  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (!resolved.length) {
    throw new Error("Could not resolve that image host.");
  }
  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error("That image host resolves to a restricted network address.");
    }
  }
  return parsed;
}
async function fetchSafeRemoteImage(rawUrl) {
  let currentUrl = await validateExternalImageUrl(rawUrl);
  for (let hop = 0; hop < 3; hop += 1) {
    const res = await fetch(currentUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(6500),
      headers: {
        Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
        Referer: `${currentUrl.origin}/`,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
      }
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) {
        throw new Error("Remote image redirect had no target.");
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await validateExternalImageUrl(nextUrl);
      continue;
    }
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
  throw new Error("Too many redirects while loading that product image.");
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
function isDirectProductPageUrl(rawUrl) {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    const full = `${pathname}${parsed.search}`.toLowerCase();
    if (/^\/s(\/|$)|\/(search|searchb|catalogsearch|collections|category|categories|brand|brands|c)(\/|$|\?)|[?&](q|k|text|searchtext|query)=/i.test(full)) {
      return false;
    }
    if (host.includes("amazon.")) {
      return /\/(dp|gp\/product)\/[a-z0-9]{10}/i.test(pathname);
    }
    if (host.includes("flipkart.")) {
      return /\/p\/itm[a-z0-9]+/i.test(pathname);
    }
    if (host.includes("myntra.")) {
      return /\/[0-9]{5,}\/buy(\/|$)/i.test(pathname);
    }
    if (host.includes("ajio.")) {
      return /\/p\/[a-z0-9_-]{4,}/i.test(pathname);
    }
    if (host.includes("tatacliq.")) {
      return /\/p-mp[0-9]+/i.test(pathname);
    }
    if (host.includes("nykaa")) {
      return /\/p\/[0-9]{4,}/i.test(pathname);
    }
    if (host.includes("croma.")) {
      return /\/p\/[0-9]{4,}/i.test(pathname);
    }
    if (host.includes("reliancedigital.")) {
      return /\/(product|p)\/[a-z0-9_-]{4,}/i.test(pathname);
    }
    if (host.includes("vijaysales.") || host.includes("jiomart.")) {
      return /\/p\/[a-z0-9_-]{3,}/i.test(pathname);
    }
    return /\/(dp|p|pn|prn|pd|product|products|item|buy)\/[^/]+/i.test(pathname);
  } catch {
    return false;
  }
}
const compareProductCache = /* @__PURE__ */ new Map();
async function startServer() {
  const app = express();
  app.use(express.json({ limit: "8mb" }));
  app.use("/api", (req, res, next) => {
    const reqOrigin = req.headers.origin;
    if (reqOrigin) {
      res.setHeader("Access-Control-Allow-Origin", reqOrigin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Credentials", "true");
    } else {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    if (req.method === "OPTIONS") {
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
      const cleanTitle = cleanSeoTitle(productTitle);
      const brandHint = String(body.brand || "").trim().slice(0, 80);
      const currentSite = String(body.currentSite || "").trim().slice(0, 80);
      const currentPrice = parseINRNumber(body.currentPrice);
      const rawImageUrl = typeof body.imageUrl === "string" ? body.imageUrl.trim() : "";
      let imageBase64 = "";
      let mimeType = "";
      let imageFetchNote = "";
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
      } else if (!rawImageUrl && cleanTitle.length < 4) {
        res.status(400).json({
          error: "Please upload a product photo, paste an HTTPS product image URL, or enter a product title.",
          code: "MISSING_INPUT"
        });
        return;
      }
      const cacheKey = buildVisualCacheKey({
        cleanTitle,
        currentSite,
        currentPrice,
        imageBase64,
        imageUrl: rawImageUrl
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
        if (!imageBase64 && rawImageUrl) {
          try {
            const fetched = await fetchSafeRemoteImage(rawImageUrl);
            imageBase64 = fetched.base64;
            mimeType = fetched.mimeType;
          } catch (imgErr) {
            if (cleanTitle.length >= 4) {
              imageFetchNote = imgErr instanceof Error ? imgErr.message : "Image CDN restricted server download";
            } else {
              throw imgErr;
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
          currentSite ? `Current site: ${currentSite}` : "",
          currentPrice > 0 ? `Current price: ${formatINR(currentPrice)} (${currentPrice} INR)` : ""
        ].filter(Boolean).join("\n");
        const prompt = `You are a live Indian e-commerce & quick-commerce price comparison engine for NetCheapest India.

TASK:
1. ${imageBase64 ? "Examine the product image (and context if given) to identify the EXACT brand, model, variant/capacity, and color." : "Analyze the exact product title (brand, model, variant/capacity, color)."}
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
        const isGenericTitleWithImage = Boolean(imageBase64 && mimeType && !hasSpecificServerModelToken(cleanTitle, brandHint));
        let parsed = null;
        const sourcesMap = /* @__PURE__ */ new Map();
        let rawMatches = [];
        let usedDirectFallback = false;

        const visualOpts = {
          sourceImageBase64: imageBase64,
          sourceMimeType: mimeType,
          sourceImageUrl: rawImageUrl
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
          if (!wasClipVerified && hasConflictingServerColor(targetColorRef, candTitle)) {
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
            imageUrl: normalizeCandidateImageUrl(item?.imageUrl || ""),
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
  // ---- Canonical Cross-Retailer Offer Registry (Memory + Redis + PostgreSQL) ----
  const CANONICAL_FRESHNESS_MS = 20 * 60 * 1000;
  const canonicalOfferRegistry = new Map();

  function getMemoryCanonicalOffers(canonicalId) {
    const entry = canonicalOfferRegistry.get(canonicalId);
    if (!entry) return [];
    const now = Date.now();
    const fresh = [];
    for (const [storeId, offer] of entry.entries()) {
      const ts = new Date(offer.checkedAt || 0).getTime();
      if (now - ts <= CANONICAL_FRESHNESS_MS) {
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
      if (!storeId || !Number.isFinite(offer.price) || offer.price < 50 || !offer.url) continue;
      const existing = storeMap.get(storeId);
      const nextTs = new Date(offer.checkedAt || Date.now()).getTime();
      const prevTs = existing ? new Date(existing.checkedAt || 0).getTime() : 0;
      if (!existing || nextTs >= prevTs) {
        storeMap.set(storeId, {
          ...offer,
          storeId,
          storeName: canonicalStoreNameFromId(storeId, offer.storeName),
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
    const effectiveRefPrice = currentPrice > 0 ? currentPrice : referencePrice;
    const redisKey = `canonical:offers:${canonicalId}`;

    // 1. Load previously verified fresh offers for this canonical product (unless forceRefresh)
    let storedOffers = [];
    let dbProductId = null;
    if (!forceRefresh) {
      storedOffers.push(...getMemoryCanonicalOffers(canonicalId));
      try {
        const redisCached = await cacheGet(redisKey);
        if (Array.isArray(redisCached?.offers)) {
          storedOffers.push(...redisCached.offers);
        }
      } catch {
        // Redis is optional
      }
      try {
        const dbRes = await Promise.race([
          getFreshCanonicalOffers(canonicalId, CANONICAL_FRESHNESS_MS),
          sleep(1500).then(() => ({ productId: null, offers: [] })),
        ]);
        if (dbRes?.productId) dbProductId = dbRes.productId;
        if (Array.isArray(dbRes?.offers)) storedOffers.push(...dbRes.offers);
      } catch {
        // PostgreSQL is optional / non-blocking
      }
    }

    // 2. Validate any browser-discovered offers sent by the Chrome extension
    const validatedBrowserOffers = [];
    const validatedBrowserUnavailable = [];
    const validatedBrowserStatuses = [];

    if (Array.isArray(browserStatuses)) {
      for (const st of browserStatuses) {
        const sid = normalizeStoreId(st?.storeId || st?.storeName);
        if (!sid) continue;
        validatedBrowserStatuses.push({
          storeId: sid,
          storeName: canonicalStoreNameFromId(sid, st?.storeName),
          status: String(st?.status || "not_found").slice(0, 40),
          reason: String(st?.reason || "").slice(0, 140),
          checkedAt: st?.checkedAt || new Date().toISOString(),
        });
      }
    }

    if (Array.isArray(browserDiscoveredOffers)) {
      for (const raw of browserDiscoveredOffers) {
        const sid = normalizeStoreId(raw?.storeId || raw?.storeName);
        const price = parseINRNumber(raw?.price ?? raw?.priceINR);
        const safeUrl = sanitizeHttpUrl(raw?.url);
        const matchedTitle = String(raw?.matchedTitle || raw?.title || "").trim().slice(0, 240);
        if (!sid || !safeUrl || !isDirectProductPageUrl(safeUrl)) continue;
        if (raw?.inStock === false) {
          validatedBrowserUnavailable.push({
            storeId: sid,
            storeName: canonicalStoreNameFromId(sid, raw?.storeName),
            matchedTitle,
            url: safeUrl,
            inStock: false,
            reason: "Out of stock",
          });
          continue;
        }
        if (price < 50 || price > 2e6) {
          validatedBrowserUnavailable.push({
            storeId: sid,
            storeName: canonicalStoreNameFromId(sid, raw?.storeName),
            matchedTitle,
            url: safeUrl,
            inStock: true,
            reason: "Price unavailable",
          });
          continue;
        }
        if (effectiveRefPrice > 300 && (price < effectiveRefPrice * 0.25 || price > effectiveRefPrice * 2.4)) {
          continue;
        }
        // Re-verify title match on server unless it was already strictly CLIP-verified
        const score = matchedTitle ? scoreCanonicalProductMatch(title, matchedTitle, { brandHint: brand }) : 0;
        const clipOk = typeof raw?.clipSimilarity === "number" && raw.clipSimilarity >= 0.87;
        if (score < 0.62 && !clipOk) continue;

        validatedBrowserOffers.push({
          storeId: sid,
          storeName: canonicalStoreNameFromId(sid, raw?.storeName),
          matchedTitle: matchedTitle || identity.cleanedTitle,
          price,
          url: safeUrl,
          imageUrl: sanitizeHttpUrl(raw?.imageUrl || ""),
          inStock: true,
          matchScore: score || Number(raw?.matchScore || 0.85),
          clipSimilarity: typeof raw?.clipSimilarity === "number" ? raw.clipSimilarity : undefined,
          colorSimilarity: typeof raw?.colorSimilarity === "number" ? raw.colorSimilarity : undefined,
          checkedAt: raw?.checkedAt || new Date().toISOString(),
          source: "browser_verified",
        });
      }
    }

    if (Array.isArray(browserUnavailableOffers)) {
      for (const raw of browserUnavailableOffers) {
        const sid = normalizeStoreId(raw?.storeId || raw?.storeName);
        if (!sid) continue;
        validatedBrowserUnavailable.push({
          storeId: sid,
          storeName: canonicalStoreNameFromId(sid, raw?.storeName),
          matchedTitle: String(raw?.matchedTitle || raw?.title || "").trim().slice(0, 240),
          url: sanitizeHttpUrl(raw?.url || ""),
          inStock: raw?.inStock !== false,
          reason: String(raw?.reason || "Price unavailable").slice(0, 140),
        });
      }
    }

    // 3. Determine which retailers still need a live parallel server check
    const alreadyFreshStoreIds = new Set();
    if (!forceRefresh) {
      for (const o of storedOffers) {
        const sid = normalizeStoreId(o.storeId || o.storeName);
        if (sid) alreadyFreshStoreIds.add(sid);
      }
    }
    for (const o of validatedBrowserOffers) {
      alreadyFreshStoreIds.add(o.storeId);
    }
    if (normCurrentId && currentPrice >= 50 && safeCurrentUrl && inStock !== false) {
      alreadyFreshStoreIds.add(normCurrentId);
    }

    const targetRetailers = getTargetRetailersForCategory(identity.category);
    const missingStores = forceRefresh
      ? targetRetailers.filter((id) => id !== normCurrentId || !safeCurrentUrl || currentPrice < 50)
      : targetRetailers.filter((id) => !alreadyFreshStoreIds.has(id));

    let serverOffers = [];
    let serverUnavailable = [];
    let serverStatuses = [];

    if (!skipServerLiveFetch && missingStores.length > 0 && identity.hasSpecificModel) {
      const skipIds = targetRetailers.filter((id) => !missingStores.includes(id));
      const directData = await fetchDirectIndianStoreMatches(title, brand || identity.brand, {
        sourceImageUrl: safeImageUrl,
        referencePrice: effectiveRefPrice,
        skipStoreIds: skipIds,
      });
      serverOffers = (directData.matches || []).map((m) => ({
        storeId: normalizeStoreId(m.storeId || m.storeName),
        storeName: canonicalStoreNameFromId(m.storeId || m.storeName, m.storeName),
        matchedTitle: m.matchedTitle || m.productTitle || identity.cleanedTitle,
        price: parseINRNumber(m.price ?? m.priceINR),
        url: sanitizeHttpUrl(m.url),
        imageUrl: sanitizeHttpUrl(m.imageUrl || ""),
        inStock: true,
        matchScore: Number(m.matchScore ?? m.score ?? 0.8),
        clipSimilarity: m.clipSimilarity,
        colorSimilarity: m.colorSimilarity,
        checkedAt: m.checkedAt || new Date().toISOString(),
        source: "server_live",
      }));
      serverUnavailable = directData.unavailableOffers || [];
      serverStatuses = directData.retailerStatuses || [];
    }

    // 4. Merge all verified offers strictly via buildCanonicalComparisonResult
    const allVerifiedCandidates = [
      ...storedOffers,
      ...serverOffers,
      ...validatedBrowserOffers,
    ];
    const allUnavailable = [...serverUnavailable, ...validatedBrowserUnavailable];
    const allStatuses = [...serverStatuses, ...validatedBrowserStatuses];

    const comparison = buildCanonicalComparisonResult({
      identity,
      currentSite,
      currentSiteId: normCurrentId,
      currentPrice,
      currentUrl: safeCurrentUrl,
      currentInStock: inStock,
      currentImageUrl: safeImageUrl,
      verifiedOffers: allVerifiedCandidates,
      unavailableOffers: allUnavailable,
      retailerStatuses: allStatuses,
      freshnessWindowMs: CANONICAL_FRESHNESS_MS,
    });

    // 5. Persist merged verified offers into canonical memory + Redis cache immediately
    if (comparison.stores.length > 0) {
      const persistableOffers = comparison.stores.map((s) => ({
        storeId: s.storeId,
        storeName: s.storeName,
        matchedTitle: s.matchedTitle,
        price: s.price,
        url: s.url,
        imageUrl: s.imageUrl,
        matchScore: s.matchScore,
        checkedAt: s.checkedAt,
        source: s.source === "current" ? "verified_page" : s.source,
      }));
      mergeMemoryCanonicalOffers(canonicalId, persistableOffers);
      cacheSet(redisKey, { canonicalId, offers: persistableOffers, updatedAt: comparison.verifiedAt }, 1200).catch(() => {});
    }

    // 6. Optional non-blocking ML scoring + PostgreSQL persistence + genuine price history (strictly bounded timeout)
    const anchorPrice = comparison.lowestPrice || effectiveRefPrice;
    if (comparison.stores.length > 0) {
      await Promise.race([
        Promise.all(
          comparison.stores.map(async (store) => {
            try {
              const mlRes = await classifyProductMatch({
                titleA: identity.cleanedTitle || title,
                titleB: store.matchedTitle || title,
                brandA: identity.brand || brand,
                brandB: identity.brand || brand,
                priceA: anchorPrice,
                priceB: store.price,
              });
              store.mlMatchConfidence = mlRes.confidence;
              store.sbertSimilarity = mlRes.sbertSimilarity;
              store.mlIsMatch = mlRes.isMatch;
              store.shapExplanation = mlRes.shapContributions?.slice(0, 4) || [];
              store.mlRuntime = mlRes.runtimeSource;
            } catch {
              // Non-blocking
            }
          })
        ),
        sleep(2500),
      ]);
    }

    let genuineHistory = [];
    try {
      await Promise.race([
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
        sleep(2500),
      ]);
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
        currentPrice: currentOffer ? currentOffer.price : (currentPrice > 0 ? currentPrice : comparison.highestPrice),
        siteId: normCurrentId || (defaultProductSite ? defaultProductSite.storeId : "store"),
        siteName: currentSite || (defaultProductSite ? defaultProductSite.storeName : "Indian Stores"),
        url: safeCurrentUrl || comparison.lowestStoreUrl || "",
      },
      stores: comparison.stores,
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

  startScheduledPriceTracker(fetchDirectIndianStoreMatches);
  if (process.env.NODE_ENV !== "production") {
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
    console.log(`NetCheapest India server running on http://localhost:${PORT}`);
  });
}
startServer();
