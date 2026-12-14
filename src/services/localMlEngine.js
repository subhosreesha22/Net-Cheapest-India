import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SBERT_MODEL_ID,
  embedTextBatchWithTransformers,
  embedTextWithTransformers,
} from './transformersEngine.js';
import {
  extractMatchTokens,
  extractStructuredAttributes,
  foldDoubleLetters,
  hasConflictingColor,
  hasConflictingSpecs,
  isSignificantModelNumber,
  scoreCanonicalProductMatch,
  tokensFuzzyMatch,
} from '../engine/canonicalProduct.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../data');

const MIN_HISTORY_POINTS_FOR_FORECAST = 5;

const RF_FEATURE_NAMES = [
  'sbert_cosine_similarity',
  'brand_exact_match',
  'canonical_token_jaccard',
  'canonical_match_score',
  'numeric_spec_match_ratio',
  'structured_attr_conflict',
  'price_ratio_closeness',
];

const XGB_FEATURE_NAMES = [
  'lag1_ratio',
  'lag2_ratio',
  'lag3_ratio',
  'rolling_mean_ratio',
  'rolling_std_ratio',
  'pct_change_recent',
  'month_sin',
  'month_cos',
  'is_festival_window',
];

function parseCsvLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

function loadCsv(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf-8').trim();
  const lines = raw.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = parseCsvLine(line);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h.trim()] = (vals[idx] ?? '').trim();
    });
    return obj;
  });
}

function fnv1aHash(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Offline deterministic fallback 384-dim dense vector if Transformers.js ONNX model cannot be fetched.
 */
export function computeLocalTextEmbedding(text, dims = 384) {
  const vec = new Float64Array(dims);
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/(\d+(?:\.\d+)?)\s+(gb|tb|ml|gm|g|kg|mm|cm|mah|w)\b/gi, '$1$2')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return Array.from(vec);
  const words = cleaned.split(' ').filter((w) => w.length >= 2);

  for (const w of words) {
    const h = fnv1aHash(`w:${w}`);
    const idx = h % dims;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * (/\d/.test(w) ? 2.2 : 1.5);
  }
  for (let i = 0; i < words.length - 1; i += 1) {
    const bg = `${words[i]}_${words[i + 1]}`;
    const h = fnv1aHash(`b:${bg}`);
    vec[h % dims] += ((h & 1) === 0 ? 1 : -1) * 1.4;
  }
  const compact = ` ${cleaned} `;
  for (let i = 0; i <= compact.length - 3; i += 1) {
    const tri = compact.slice(i, i + 3);
    const h = fnv1aHash(`c:${tri}`);
    vec[h % dims] += ((h & 1) === 0 ? 1 : -1) * 0.45;
  }

  let normSq = 0;
  for (let i = 0; i < dims; i += 1) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq) || 1;
  return Array.from(vec, (v) => Number((v / norm).toFixed(6)));
}

export function cosineSimilarity(vecA, vecB) {
  if (!vecA?.length || !vecB?.length || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    dot += vecA[i] * vecB[i];
    na += vecA[i] * vecA[i];
    nb += vecB[i] * vecB[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom <= 1e-9) return 0;
  return Math.max(-1, Math.min(1, dot / denom));
}

function buildPairFeatureVector(titleA, titleB, sbertSim, brandA = '', brandB = '', priceA = 0, priceB = 0) {
  const toksA = extractMatchTokens(titleA, { stripFluff: true });
  const toksB = extractMatchTokens(titleB, { stripFluff: true });
  const foldedA = new Set(toksA.map(foldDoubleLetters));
  const foldedB = new Set(toksB.map(foldDoubleLetters));

  const ba = foldDoubleLetters((brandA || toksA[0] || '').toLowerCase().replace(/[^a-z0-9]+/g, ''));
  const bb = foldDoubleLetters((brandB || toksB[0] || '').toLowerCase().replace(/[^a-z0-9]+/g, ''));
  const brandMatch =
    ba && bb && (ba === bb || ba.includes(bb) || bb.includes(ba) || tokensFuzzyMatch(ba, bb)) ? 1 : 0;

  let inter = 0;
  for (const t of foldedA) {
    if (foldedB.has(t) || [...foldedB].some((b) => tokensFuzzyMatch(t, b))) inter += 1;
  }
  const unionLen = foldedA.size + foldedB.size - inter;
  const jaccard = unionLen > 0 ? inter / unionLen : 0;

  const canonicalScore = scoreCanonicalProductMatch(titleA, titleB, { brandHint: brandA || brandB });

  const isMandatoryModelNum = (t) =>
    /\d/.test(t) &&
    !/^(1|2|3|4|5)g$/i.test(t) &&
    !/^\d+(?:gb|tb)$/i.test(t) &&
    !/^\d+(?:\.\d+)?(?:ml|g|gm|gms|kg|l|ltr|oz|pack|pcs|pc|units?|cm|mm|m|inch|inches|in|ft|w|watt|watts|mah|hz|hrs?|hours?|mins?|min)$/i.test(t) &&
    !/^spf\d+$/i.test(t) &&
    (!/^\d{1,2}$/.test(t) || isSignificantModelNumber(t));

  const extractSpecNums = (toks) =>
    new Set(
      toks.filter(
        (t) =>
          /\d/.test(t) &&
          !/^(1|2|3|4|5)g$/i.test(t) &&
          (!/^\d{1,2}$/.test(t) || isSignificantModelNumber(t))
      )
    );
  const numA = extractSpecNums(toksA);
  const numB = extractSpecNums(toksB);
  let numRatio = 1;
  if (numA.size || numB.size) {
    let nInter = 0;
    for (const n of numA) if (numB.has(n)) nInter += 1;
    const nUnion = numA.size + numB.size - nInter;
    numRatio = nUnion > 0 ? nInter / nUnion : 0;
  }

  const modelNumsA = toksA.filter(isMandatoryModelNum);
  const modelNumsB = toksB.filter(isMandatoryModelNum);
  const compactA = toksA.join('');
  const compactB = toksB.join('');
  const hasModelNumMismatch =
    (modelNumsA.length > 0 &&
      modelNumsA.some((m) => (/^\d{1,2}$/.test(m) ? !toksB.includes(m) : !toksB.includes(m) && !compactB.includes(m)))) ||
    (modelNumsB.length > 0 &&
      modelNumsB.some((m) => (/^\d{1,2}$/.test(m) ? !toksA.includes(m) : !toksA.includes(m) && !compactA.includes(m))));

  const attrsA = extractStructuredAttributes(titleA);
  const attrsB = extractStructuredAttributes(titleB);
  const structuredConflict =
    hasConflictingSpecs(attrsA, attrsB) || hasConflictingColor(titleA, titleB) || hasModelNumMismatch ? 1 : 0;

  const priceRatio =
    priceA > 0 && priceB > 0 ? Math.min(priceA, priceB) / Math.max(priceA, priceB) : 0.85;

  return [sbertSim, brandMatch, jaccard, canonicalScore, numRatio, structuredConflict, priceRatio];
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function giniImpurity(labels) {
  if (!labels.length) return 0;
  let pos = 0;
  for (const y of labels) if (y === 1) pos += 1;
  const p = pos / labels.length;
  return 2 * p * (1 - p);
}

function buildCartTree(X, y, depth, maxDepth, rng, featureGains) {
  const n = y.length;
  let pos = 0;
  for (const lbl of y) if (lbl === 1) pos += 1;
  const prob = n > 0 ? pos / n : 0.5;

  if (depth >= maxDepth || n < 5 || pos === 0 || pos === n) {
    return { leaf: true, value: prob, prob, cover: n };
  }

  const numFeatures = X[0].length;
  const mTry = Math.max(2, Math.floor(Math.sqrt(numFeatures)) + 1);
  const featIndices = Array.from({ length: numFeatures }, (_, i) => i);
  for (let i = featIndices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [featIndices[i], featIndices[j]] = [featIndices[j], featIndices[i]];
  }
  const candidates = featIndices.slice(0, mTry);

  const parentGini = giniImpurity(y);
  let bestGain = 0;
  let bestFeat = -1;
  let bestThresh = 0;
  let bestLeftIdx = null;
  let bestRightIdx = null;

  for (const f of candidates) {
    const vals = Array.from(new Set(X.map((row) => row[f]))).sort((a, b) => a - b);
    if (vals.length < 2) continue;
    for (let v = 0; v < vals.length - 1; v += 1) {
      const thresh = (vals[v] + vals[v + 1]) / 2;
      const leftIdx = [];
      const rightIdx = [];
      const leftY = [];
      const rightY = [];
      for (let i = 0; i < n; i += 1) {
        if (X[i][f] <= thresh) {
          leftIdx.push(i);
          leftY.push(y[i]);
        } else {
          rightIdx.push(i);
          rightY.push(y[i]);
        }
      }
      if (leftY.length < 2 || rightY.length < 2) continue;
      const weighted =
        (leftY.length / n) * giniImpurity(leftY) + (rightY.length / n) * giniImpurity(rightY);
      const gain = parentGini - weighted;
      if (gain > bestGain) {
        bestGain = gain;
        bestFeat = f;
        bestThresh = thresh;
        bestLeftIdx = leftIdx;
        bestRightIdx = rightIdx;
      }
    }
  }

  if (bestFeat === -1 || !bestLeftIdx || !bestRightIdx) {
    return { leaf: true, value: prob, prob, cover: n };
  }

  featureGains[bestFeat] += bestGain * n;

  return {
    leaf: false,
    feature: bestFeat,
    threshold: bestThresh,
    cover: n,
    left: buildCartTree(
      bestLeftIdx.map((i) => X[i]),
      bestLeftIdx.map((i) => y[i]),
      depth + 1,
      maxDepth,
      rng,
      featureGains
    ),
    right: buildCartTree(
      bestRightIdx.map((i) => X[i]),
      bestRightIdx.map((i) => y[i]),
      depth + 1,
      maxDepth,
      rng,
      featureGains
    ),
  };
}

function predictTree(tree, row) {
  let node = tree;
  while (!node.leaf) {
    node = row[node.feature] <= node.threshold ? node.left : node.right;
  }
  return node.value;
}

function expectedTreeValue(node) {
  if (node.leaf) return node.value;
  const total = Math.max(1, node.cover || (node.left.cover + node.right.cover));
  return (
    (node.left.cover / total) * expectedTreeValue(node.left) +
    (node.right.cover / total) * expectedTreeValue(node.right)
  );
}

/**
 * Exact TreeSHAP (Lundberg et al., Nature Machine Intelligence 2020 — Algorithm 2).
 * Guarantees local accuracy: expectedValue + sum(phi_i) === f(x).
 */
function extendPath(pathArr, pz, po, pi) {
  const next = pathArr.map((el) => ({ ...el }));
  const depth = next.length;
  next.push({ d: pi, z: pz, o: po, w: depth === 0 ? 1 : 0 });
  for (let i = depth - 1; i >= 0; i -= 1) {
    next[i + 1].w += (po * next[i].w * (i + 1)) / (depth + 1);
    next[i].w = (pz * next[i].w * (depth - i)) / (depth + 1);
  }
  return next;
}

function unwindPath(pathArr, idx) {
  const depth = pathArr.length - 1;
  const next = pathArr.slice(0, depth).map((el) => ({ ...el }));
  const n = pathArr[depth].w;
  const po = pathArr[idx].o;
  const pz = pathArr[idx].z;
  let running = n;

  if (po !== 0) {
    for (let i = depth - 1; i >= 0; i -= 1) {
      const t = next[i].w;
      next[i].w = (running * (depth + 1)) / ((i + 1) * po);
      running = t - (next[i].w * pz * (depth - i)) / (depth + 1);
    }
  } else {
    for (let i = depth - 1; i >= 0; i -= 1) {
      next[i].w = (next[i].w * (depth + 1)) / (pz * (depth - i));
    }
  }

  for (let i = idx; i < depth; i += 1) {
    next[i].d = pathArr[i + 1].d;
    next[i].z = pathArr[i + 1].z;
    next[i].o = pathArr[i + 1].o;
  }
  return next;
}

function unwoundPathSum(pathArr, idx) {
  const depth = pathArr.length - 1;
  const po = pathArr[idx].o;
  const pz = pathArr[idx].z;
  let total = 0;
  let running = pathArr[depth].w;

  if (po !== 0) {
    for (let i = depth - 1; i >= 0; i -= 1) {
      const tmp = (running * (depth + 1)) / ((i + 1) * po);
      total += tmp;
      running = pathArr[i].w - (tmp * pz * (depth - i)) / (depth + 1);
    }
  } else {
    for (let i = depth - 1; i >= 0; i -= 1) {
      total += (pathArr[i].w * (depth + 1)) / (pz * (depth - i));
    }
  }
  return total;
}

function treeShapRecurse(node, x, pathArr, pz, po, pi, phi) {
  const nextPath = extendPath(pathArr, pz, po, pi);
  if (node.leaf) {
    for (let i = 1; i < nextPath.length; i += 1) {
      const w = unwoundPathSum(nextPath, i);
      phi[nextPath[i].d] += w * (nextPath[i].o - nextPath[i].z) * node.value;
    }
    return;
  }

  const hot = x[node.feature] <= node.threshold ? node.left : node.right;
  const cold = hot === node.left ? node.right : node.left;

  let iz = 1;
  let io = 1;
  let reducedPath = nextPath;
  const existingIdx = nextPath.findIndex((el) => el.d === node.feature);
  if (existingIdx !== -1) {
    iz = nextPath[existingIdx].z;
    io = nextPath[existingIdx].o;
    reducedPath = unwindPath(nextPath, existingIdx);
  }

  const totalCover = Math.max(1, node.cover || (hot.cover + cold.cover));
  treeShapRecurse(hot, x, reducedPath, (iz * hot.cover) / totalCover, io, node.feature, phi);
  treeShapRecurse(cold, x, reducedPath, (iz * cold.cover) / totalCover, 0, node.feature, phi);
}

function computeExactTreeShapSingle(tree, x, numFeatures) {
  const phi = new Array(numFeatures).fill(0);
  treeShapRecurse(tree, x, [], 1, 1, -1, phi);
  return phi;
}

function computeExactTreeShapForest(forest, x) {
  const numFeatures = forest.featureMeans.length;
  const phiSum = new Array(numFeatures).fill(0);
  let baseSum = 0;
  for (const tree of forest.trees) {
    const phi = computeExactTreeShapSingle(tree, x, numFeatures);
    baseSum += expectedTreeValue(tree);
    for (let i = 0; i < numFeatures; i += 1) phiSum[i] += phi[i];
  }
  const n = Math.max(1, forest.trees.length);
  return {
    baseValue: baseSum / n,
    phi: phiSum.map((v) => v / n),
  };
}

function computeExactTreeShapBoosted(model, x) {
  const numFeatures = model.featureMeans.length;
  const phiSum = new Array(numFeatures).fill(0);
  let baseValue = model.basePrediction;
  for (const tree of model.trees) {
    const phi = computeExactTreeShapSingle(tree, x, numFeatures);
    baseValue += model.learningRate * expectedTreeValue(tree);
    for (let i = 0; i < numFeatures; i += 1) {
      phiSum[i] += model.learningRate * phi[i];
    }
  }
  return { baseValue, phi: phiSum };
}

function trainRandomForest(X, y, nTrees = 65, maxDepth = 6, seed = 42) {
  const rng = mulberry32(seed);
  const trees = [];
  const featureGains = new Array(X[0].length).fill(0);

  for (let t = 0; t < nTrees; t += 1) {
    const sampleX = [];
    const sampleY = [];
    for (let i = 0; i < X.length; i += 1) {
      const idx = Math.floor(rng() * X.length);
      sampleX.push(X[idx]);
      sampleY.push(y[idx]);
    }
    trees.push(buildCartTree(sampleX, sampleY, 0, maxDepth, rng, featureGains));
  }

  const totalGain = featureGains.reduce((a, b) => a + b, 0) || 1;
  const featureImportances = featureGains.map((g) => g / totalGain);
  const featureMeans = X[0].map(
    (_, col) => X.reduce((sum, row) => sum + row[col], 0) / Math.max(1, X.length)
  );

  return { trees, featureImportances, featureMeans };
}

function predictForestProb(forest, row) {
  let sum = 0;
  for (const tree of forest.trees) {
    sum += predictTree(tree, row);
  }
  return sum / Math.max(1, forest.trees.length);
}

function buildRegTree(X, residuals, depth, maxDepth, featureGains) {
  const n = residuals.length;
  const mean = n > 0 ? residuals.reduce((a, b) => a + b, 0) / n : 0;
  if (depth >= maxDepth || n < 6) {
    return { leaf: true, value: mean, cover: n };
  }

  const baseVar = residuals.reduce((s, r) => s + (r - mean) ** 2, 0);
  let bestReduction = 0;
  let bestFeat = -1;
  let bestThresh = 0;
  let bestLeft = null;
  let bestRight = null;

  for (let f = 0; f < X[0].length; f += 1) {
    const vals = Array.from(new Set(X.map((row) => row[f]))).sort((a, b) => a - b);
    if (vals.length < 2) continue;
    const step = Math.max(1, Math.floor(vals.length / 16));
    for (let v = 0; v < vals.length - 1; v += step) {
      const thresh = (vals[v] + vals[v + 1]) / 2;
      const leftIdx = [];
      const rightIdx = [];
      let lSum = 0;
      let rSum = 0;
      for (let i = 0; i < n; i += 1) {
        if (X[i][f] <= thresh) {
          leftIdx.push(i);
          lSum += residuals[i];
        } else {
          rightIdx.push(i);
          rSum += residuals[i];
        }
      }
      if (leftIdx.length < 3 || rightIdx.length < 3) continue;
      const lMean = lSum / leftIdx.length;
      const rMean = rSum / rightIdx.length;
      let sse = 0;
      for (const i of leftIdx) sse += (residuals[i] - lMean) ** 2;
      for (const i of rightIdx) sse += (residuals[i] - rMean) ** 2;
      const reduction = baseVar - sse;
      if (reduction > bestReduction) {
        bestReduction = reduction;
        bestFeat = f;
        bestThresh = thresh;
        bestLeft = leftIdx;
        bestRight = rightIdx;
      }
    }
  }

  if (bestFeat === -1 || !bestLeft || !bestRight) {
    return { leaf: true, value: mean, cover: n };
  }

  featureGains[bestFeat] += bestReduction;

  return {
    leaf: false,
    feature: bestFeat,
    threshold: bestThresh,
    cover: n,
    left: buildRegTree(
      bestLeft.map((i) => X[i]),
      bestLeft.map((i) => residuals[i]),
      depth + 1,
      maxDepth,
      featureGains
    ),
    right: buildRegTree(
      bestRight.map((i) => X[i]),
      bestRight.map((i) => residuals[i]),
      depth + 1,
      maxDepth,
      featureGains
    ),
  };
}

function predictRegTree(tree, row) {
  let node = tree;
  while (!node.leaf) {
    node = row[node.feature] <= node.threshold ? node.left : node.right;
  }
  return node.value;
}

function trainBoostedRegressor(X, y, nEstimators = 50, learningRate = 0.08, maxDepth = 3) {
  const basePrediction = y.reduce((a, b) => a + b, 0) / Math.max(1, y.length);
  const preds = new Array(y.length).fill(basePrediction);
  const trees = [];
  const featureGains = new Array(X[0].length).fill(0);

  for (let m = 0; m < nEstimators; m += 1) {
    const residuals = y.map((yi, i) => yi - preds[i]);
    const tree = buildRegTree(X, residuals, 0, maxDepth, featureGains);
    trees.push(tree);
    for (let i = 0; i < X.length; i += 1) {
      preds[i] += learningRate * predictRegTree(tree, X[i]);
    }
  }

  const totalGain = featureGains.reduce((a, b) => a + b, 0) || 1;
  const featureImportances = featureGains.map((g) => g / totalGain);
  const featureMeans = X[0].map(
    (_, col) => X.reduce((sum, row) => sum + row[col], 0) / Math.max(1, X.length)
  );

  return { basePrediction, learningRate, trees, featureImportances, featureMeans };
}

function predictBoosted(model, row) {
  let val = model.basePrediction;
  for (const tree of model.trees) {
    val += model.learningRate * predictRegTree(tree, row);
  }
  return val;
}

function computeBinaryMetrics(probsOrPreds, labels, threshold = 0.5) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  for (let i = 0; i < labels.length; i += 1) {
    const pred = probsOrPreds[i] >= threshold ? 1 : 0;
    const actual = labels[i];
    if (pred === 1 && actual === 1) tp += 1;
    else if (pred === 1 && actual === 0) fp += 1;
    else if (pred === 0 && actual === 1) fn += 1;
    else tn += 1;
  }
  const accuracy = (tp + tn) / Math.max(1, tp + tn + fp + fn);
  const precision = tp / Math.max(1, tp + fp);
  const recall = tp / Math.max(1, tp + fn);
  const f1Score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    accuracy: Number(accuracy.toFixed(4)),
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1Score: Number(f1Score.toFixed(4)),
    confusionMatrix: { tn, fp, fn, tp },
  };
}

let cachedEnginePromise = null;
let cachedValidatedThreshold = 0.5;

export function getValidatedRfThreshold() {
  return cachedValidatedThreshold;
}

async function ensureEngine() {
  if (!cachedEnginePromise) {
    cachedEnginePromise = buildEngineAsync().catch((err) => {
      cachedEnginePromise = null;
      throw err;
    });
  }
  return cachedEnginePromise;
}

export async function warmUpLocalMlEngine() {
  const engine = await ensureEngine();
  return {
    rfTrained: Boolean(engine?.rfModel),
    xgbTrained: Boolean(engine?.xgbModel),
    validatedRfThreshold: engine.validatedThreshold,
    usedTransformersSbert: engine.usedTransformersSbert,
  };
}

async function buildEngineAsync() {
  // 1. Load & evaluate Random Forest Classifier on curated Indian retail benchmark pairs using real Transformers.js SBERT embeddings
  const pairsRows = loadCsv(path.join(DATA_DIR, 'indian_retail_pairs.csv'));
  const titlesA = pairsRows.map((r) => r.title_a);
  const titlesB = pairsRows.map((r) => r.title_b);

  let usedTransformersSbert = false;
  let sims = [];
  try {
    const [embA, embB] = await Promise.all([
      embedTextBatchWithTransformers(titlesA, 24),
      embedTextBatchWithTransformers(titlesB, 24),
    ]);
    sims = pairsRows.map((_, idx) => cosineSimilarity(embA[idx], embB[idx]));
    usedTransformersSbert = true;
  } catch (err) {
    console.warn(
      '[LocalMlEngine] Transformers.js SBERT unavailable, falling back to hashed n-gram vectors:',
      err instanceof Error ? err.message : String(err)
    );
    sims = pairsRows.map((r) =>
      cosineSimilarity(computeLocalTextEmbedding(r.title_a), computeLocalTextEmbedding(r.title_b))
    );
  }

  const allX = [];
  const allY = [];
  pairsRows.forEach((row, idx) => {
    allX.push(
      buildPairFeatureVector(
        row.title_a,
        row.title_b,
        sims[idx],
        row.brand_a,
        row.brand_b,
        Number(row.price_a || 0),
        Number(row.price_b || 0)
      )
    );
    allY.push(Number(row.is_match) === 1 ? 1 : 0);
  });

  const posIdx = [];
  const negIdx = [];
  allY.forEach((lbl, idx) => (lbl === 1 ? posIdx : negIdx).push(idx));

  const splitRng = mulberry32(42);
  const shuffle = (arr) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(splitRng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  const shufPos = shuffle(posIdx);
  const shufNeg = shuffle(negIdx);

  // Stratified 5-fold Cross-Validation for leakage-free threshold selection & generalization estimate
  const kFolds = 5;
  const foldBuckets = Array.from({ length: kFolds }, () => []);
  shufPos.forEach((idx, i) => foldBuckets[i % kFolds].push(idx));
  shufNeg.forEach((idx, i) => foldBuckets[i % kFolds].push(idx));

  const oofProbs = new Array(allY.length).fill(0);
  for (let fold = 0; fold < kFolds; fold += 1) {
    const valSet = new Set(foldBuckets[fold]);
    const fTrainX = [];
    const fTrainY = [];
    for (let i = 0; i < allX.length; i += 1) {
      if (!valSet.has(i)) {
        fTrainX.push(allX[i]);
        fTrainY.push(allY[i]);
      }
    }
    const foldModel = trainRandomForest(fTrainX, fTrainY, 45, 6, 100 + fold);
    for (const idx of foldBuckets[fold]) {
      oofProbs[idx] = predictForestProb(foldModel, allX[idx]);
    }
  }

  const candidateThresholds = [0.40, 0.45, 0.50, 0.55, 0.60, 0.65];
  const thresholdSweep = candidateThresholds.map((th) => ({
    threshold: th,
    ...computeBinaryMetrics(oofProbs, allY, th),
  }));

  // Choose threshold maximizing CV F1, preferring higher precision on ties
  let bestThresholdEntry = thresholdSweep[0];
  for (const entry of thresholdSweep) {
    if (
      entry.f1Score > bestThresholdEntry.f1Score ||
      (entry.f1Score === bestThresholdEntry.f1Score && entry.precision > bestThresholdEntry.precision)
    ) {
      bestThresholdEntry = entry;
    }
  }
  const validatedThreshold = bestThresholdEntry.threshold;
  cachedValidatedThreshold = validatedThreshold;
  const crossValidationMetrics = {
    folds: kFolds,
    selectedThreshold: validatedThreshold,
    ...computeBinaryMetrics(oofProbs, allY, validatedThreshold),
    thresholdSweep,
  };

  // Stratified 75/25 hold-out split
  const posTestCount = Math.max(1, Math.round(shufPos.length * 0.25));
  const negTestCount = Math.max(1, Math.round(shufNeg.length * 0.25));
  const testIndices = [...shufPos.slice(0, posTestCount), ...shufNeg.slice(0, negTestCount)];
  const trainIndices = [...shufPos.slice(posTestCount), ...shufNeg.slice(negTestCount)];

  const XTrain = trainIndices.map((i) => allX[i]);
  const yTrain = trainIndices.map((i) => allY[i]);
  const XTest = testIndices.map((i) => allX[i]);
  const yTest = testIndices.map((i) => allY[i]);

  const rfModel = trainRandomForest(XTrain, yTrain, 65, 6, 42);
  const holdoutProbs = XTest.map((row) => predictForestProb(rfModel, row));
  const holdoutMetrics = computeBinaryMetrics(holdoutProbs, yTest, validatedThreshold);

  // Traditional non-ML baselines evaluated on the EXACT SAME 75/25 hold-out test split
  const normPlain = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const exactTitlePreds = testIndices.map((idx) =>
    normPlain(pairsRows[idx].title_a) === normPlain(pairsRows[idx].title_b) ? 1 : 0
  );
  const rawJaccardPreds = testIndices.map((idx) => {
    const a = new Set(normPlain(pairsRows[idx].title_a).split(' ').filter((w) => w.length >= 2));
    const b = new Set(normPlain(pairsRows[idx].title_b).split(' ').filter((w) => w.length >= 2));
    let inter = 0;
    for (const t of a) if (b.has(t)) inter += 1;
    const j = a.size + b.size - inter > 0 ? inter / (a.size + b.size - inter) : 0;
    return j >= 0.5 ? 1 : 0;
  });

  const traditionalBaselines = {
    evaluatedOnHoldoutSamples: testIndices.length,
    exactNormalizedTitle: computeBinaryMetrics(exactTitlePreds, yTest, 0.5),
    rawTokenJaccard050: computeBinaryMetrics(rawJaccardPreds, yTest, 0.5),
  };

  const rfFeatureImportance = RF_FEATURE_NAMES.map((name, idx) => ({
    feature: name,
    importance: Number(rfModel.featureImportances[idx].toFixed(4)),
  })).sort((a, b) => b.importance - a.importance);

  // 2. Train & Evaluate Gradient-Boosted Regressor using leakage-free per-product chronological 75/25 split
  const seriesRows = loadCsv(path.join(DATA_DIR, 'indian_price_series.csv'));
  const byProduct = new Map();
  for (const r of seriesRows) {
    if (!byProduct.has(r.product_key)) byProduct.set(r.product_key, []);
    byProduct.get(r.product_key).push({
      date: r.date,
      month: Number(r.month || 1),
      fest: Number(r.is_festival_window || 0),
      price: Number(r.price_inr || 0),
    });
  }

  const regTrainX = [];
  const regTrainY = [];
  const regTestX = [];
  const regTestY = [];
  const regTestBases = [];

  for (const list of byProduct.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const prodX = [];
    const prodY = [];
    const prodBases = [];
    for (let i = 4; i < list.length; i += 1) {
      const base = list[i - 1].price;
      if (base <= 0) continue;
      const win = list.slice(i - 4, i).map((item) => item.price);
      const meanWin = win.reduce((a, b) => a + b, 0) / win.length;
      const stdWin = Math.sqrt(win.reduce((s, p) => s + (p - meanWin) ** 2, 0) / win.length);
      const pctChg = (list[i - 1].price - list[i - 2].price) / Math.max(1, list[i - 2].price);
      const m = list[i].month;
      prodX.push([
        1.0,
        list[i - 2].price / base,
        list[i - 3].price / base,
        meanWin / base,
        stdWin / base,
        pctChg,
        Math.sin((2 * Math.PI * m) / 12),
        Math.cos((2 * Math.PI * m) / 12),
        list[i].fest,
      ]);
      prodY.push(list[i].price / base);
      prodBases.push(base);
    }
    const splitIdx = Math.max(1, Math.floor(prodX.length * 0.75));
    for (let i = 0; i < prodX.length; i += 1) {
      if (i < splitIdx) {
        regTrainX.push(prodX[i]);
        regTrainY.push(prodY[i]);
      } else {
        regTestX.push(prodX[i]);
        regTestY.push(prodY[i]);
        regTestBases.push(prodBases[i]);
      }
    }
  }

  const xgbModel = trainBoostedRegressor(regTrainX, regTrainY, 55, 0.08, 3);

  let absErrSum = 0;
  let sqErrSum = 0;
  let apeSum = 0;
  const trueInr = [];
  for (let i = 0; i < regTestX.length; i += 1) {
    const predRatio = predictBoosted(xgbModel, regTestX[i]);
    const yTrue = regTestY[i] * regTestBases[i];
    const yPred = predRatio * regTestBases[i];
    trueInr.push(yTrue);
    absErrSum += Math.abs(yTrue - yPred);
    sqErrSum += (yTrue - yPred) ** 2;
    apeSum += Math.abs(yTrue - yPred) / Math.max(1, yTrue);
  }
  const nRegTest = Math.max(1, regTestX.length);
  const maeInr = absErrSum / nRegTest;
  const rmseInr = Math.sqrt(sqErrSum / nRegTest);
  const mapePct = (apeSum / nRegTest) * 100;
  const yMean = trueInr.reduce((a, b) => a + b, 0) / nRegTest;
  const ssTot = trueInr.reduce((s, v) => s + (v - yMean) ** 2, 0) || 1;
  const r2Score = 1 - sqErrSum / ssTot;

  const xgbFeatureImportance = XGB_FEATURE_NAMES.map((name, idx) => ({
    feature: name,
    importance: Number(xgbModel.featureImportances[idx].toFixed(4)),
  })).sort((a, b) => b.importance - a.importance);

  const runtimeSource = usedTransformersSbert ? 'transformers-js-node' : 'node-ml-engine';

  return {
    rfModel,
    xgbModel,
    validatedThreshold,
    usedTransformersSbert,
    evaluation: {
      runtimeSource,
      shapMethod: 'exact_treeshap',
      modelSuite: usedTransformersSbert
        ? `Transformers.js (${SBERT_MODEL_ID} + CLIP ViT-B/32) + Random Forest + Gradient-Boosted Regressor + Exact TreeSHAP`
        : 'Random Forest Classifier + Gradient-Boosted Regressor + Exact TreeSHAP (Local Node Runtime)',
      datasetMetadata: {
        productMatchingPairs: {
          file: 'data/indian_retail_pairs.csv',
          provenance: 'curated_project_benchmark',
          description: 'Curated benchmark of Indian marketplace product title pairs (matches & hard near-miss variants) authored for offline training and validation.',
          totalPairs: pairsRows.length,
          positiveMatches: posIdx.length,
          negativeNonMatches: negIdx.length,
          classBalancePositivePct: Number(((posIdx.length / Math.max(1, pairsRows.length)) * 100).toFixed(2)),
        },
        priceSeries: {
          file: 'data/indian_price_series.csv',
          provenance: 'curated_project_benchmark',
          description: 'Curated historical INR price series across 6 flagship Indian retail SKUs; live user forecasts strictly require >= 5 genuine PostgreSQL price snapshots.',
          totalRows: seriesRows.length,
          distinctProducts: byProduct.size,
          windowedSamples: regTrainX.length + regTestX.length,
          splitStrategy: 'per_product_chronological_75_25',
        },
      },
      randomForest: {
        datasetSamples: pairsRows.length,
        trainSamples: XTrain.length,
        testSamples: XTest.length,
        validatedThreshold,
        ...holdoutMetrics,
        crossValidation5Fold: crossValidationMetrics,
        traditionalBaselines,
        featureImportance: rfFeatureImportance,
      },
      xgboost: {
        datasetSamples: regTrainX.length + regTestX.length,
        trainSamples: regTrainX.length,
        testSamples: regTestX.length,
        splitStrategy: 'per_product_chronological_75_25',
        maeInr: Number(maeInr.toFixed(2)),
        rmseInr: Number(rmseInr.toFixed(2)),
        mapePct: Number(mapePct.toFixed(2)),
        r2Score: Number(r2Score.toFixed(4)),
        minHistoryRequired: MIN_HISTORY_POINTS_FOR_FORECAST,
        featureImportance: xgbFeatureImportance,
      },
    },
  };
}

export async function localEvaluateModels() {
  const engine = await ensureEngine();
  return engine.evaluation;
}

export async function localMatchWithShap({
  titleA,
  titleB,
  brandA = '',
  brandB = '',
  priceA = 0,
  priceB = 0,
}) {
  const engine = await ensureEngine();
  const { rfModel, validatedThreshold, usedTransformersSbert } = engine;

  let semanticSim = 0;
  let sbertUsedNow = false;
  if (usedTransformersSbert) {
    try {
      const [eA, eB] = await Promise.all([
        embedTextWithTransformers(titleA),
        embedTextWithTransformers(titleB),
      ]);
      if (eA && eB) {
        semanticSim = cosineSimilarity(eA, eB);
        sbertUsedNow = true;
      }
    } catch {
      sbertUsedNow = false;
    }
  }
  if (!sbertUsedNow) {
    semanticSim = cosineSimilarity(
      computeLocalTextEmbedding(titleA),
      computeLocalTextEmbedding(titleB)
    );
  }

  const vector = buildPairFeatureVector(
    titleA,
    titleB,
    semanticSim,
    brandA,
    brandB,
    priceA,
    priceB
  );
  const fullProb = predictForestProb(rfModel, vector);
  const { baseValue, phi } = computeExactTreeShapForest(rfModel, vector);
  const reconstructed = baseValue + phi.reduce((a, b) => a + b, 0);
  const localAccuracyError = Number(Math.abs(fullProb - reconstructed).toFixed(6));

  const contributions = RF_FEATURE_NAMES.map((name, idx) => {
    const shapVal = Number(phi[idx].toFixed(4));
    return {
      feature: name,
      value: Number(vector[idx].toFixed(4)),
      shapValue: shapVal,
      direction: shapVal >= 0 ? 'supports_match' : 'opposes_match',
    };
  }).sort((a, b) => Math.abs(b.shapValue) - Math.abs(a.shapValue));

  // Hard structured attribute / model-generation conflict guard in addition to validated RF threshold
  const hasAttrConflict = vector[5] === 1;
  const isMatch = !hasAttrConflict && fullProb >= validatedThreshold;

  return {
    isMatch,
    confidence: Number(fullProb.toFixed(4)),
    thresholdUsed: validatedThreshold,
    sbertSimilarity: Number(semanticSim.toFixed(4)),
    canonicalMatchScore: Number(vector[3].toFixed(4)),
    structuredAttributeConflict: hasAttrConflict,
    shapMethod: 'exact_treeshap',
    shapBaseValue: Number(baseValue.toFixed(4)),
    shapLocalAccuracyError: localAccuracyError,
    shapContributions: contributions,
    runtimeSource: sbertUsedNow ? 'transformers-js-node' : 'node-ml-engine',
    modelName: sbertUsedNow
      ? `Transformers.js SBERT (${SBERT_MODEL_ID}) + RandomForestClassifier + Exact TreeSHAP`
      : 'RandomForestClassifier (Trained on Indian Retail Benchmark) + Exact TreeSHAP',
  };
}

export async function localPredictPriceWithShap(historyPrices = [], targetMonth = null) {
  const valid = (Array.isArray(historyPrices) ? historyPrices : [])
    .map((p) => Number(p))
    .filter((p) => Number.isFinite(p) && p > 0);

  if (valid.length < MIN_HISTORY_POINTS_FOR_FORECAST) {
    return {
      forecastAvailable: false,
      requiredPoints: MIN_HISTORY_POINTS_FOR_FORECAST,
      currentPoints: valid.length,
      recommendation: 'COLLECTING_DATA',
      reason: `Price forecasting unlocks automatically once ${MIN_HISTORY_POINTS_FOR_FORECAST} genuine historical price records are collected (${valid.length}/${MIN_HISTORY_POINTS_FOR_FORECAST} recorded so far).`,
      runtimeSource: 'transformers-js-node',
    };
  }

  const { xgbModel, usedTransformersSbert } = await ensureEngine();
  const basePrice = valid[valid.length - 1];
  const window = valid.slice(-4);
  const meanWin = window.reduce((a, b) => a + b, 0) / window.length;
  const stdWin = Math.sqrt(window.reduce((s, p) => s + (p - meanWin) ** 2, 0) / window.length);
  const pctChg = (valid[valid.length - 1] - valid[valid.length - 2]) / Math.max(1, valid[valid.length - 2]);
  const month = targetMonth || new Date().getMonth() + 1;
  const isFest = month === 8 || month === 10 || month === 11 ? 1 : 0;

  const feat = [
    1.0,
    valid[valid.length - 2] / basePrice,
    valid[valid.length - 3] / basePrice,
    meanWin / basePrice,
    stdWin / basePrice,
    pctChg,
    Math.sin((2 * Math.PI * month) / 12),
    Math.cos((2 * Math.PI * month) / 12),
    isFest,
  ];

  const rawRatio = predictBoosted(xgbModel, feat);
  const predRatio = Math.max(0.75, Math.min(1.25, rawRatio));
  const predictedPrice = Math.round(basePrice * predRatio);
  const expectedDelta = predictedPrice - Math.round(basePrice);
  const expectedPct = Number((((predictedPrice - basePrice) / basePrice) * 100).toFixed(2));
  const minRecorded = Math.min(...valid);

  let recommendation = 'BUY_NOW';
  let headline = 'Buy Now — price is stable';
  let reason = `Based on ${valid.length} genuine price records, forecasted price is ₹${predictedPrice.toLocaleString('en-IN')} (${expectedPct >= 0 ? '+' : ''}${expectedPct}%).`;

  if (expectedPct <= -2.0) {
    recommendation = 'WAIT';
    headline = `Wait — projected to dip ~₹${Math.abs(expectedDelta).toLocaleString('en-IN')}`;
    reason = `Based on ${valid.length} genuine price snapshots, boosted regression projects a ${Math.abs(expectedPct)}% drop toward ₹${predictedPrice.toLocaleString('en-IN')}.`;
  } else if (expectedPct >= 1.5 || basePrice <= minRecorded * 1.015) {
    recommendation = 'BUY_NOW';
    headline = 'Buy Now — near lowest recorded price';
    reason = `Current price (₹${Math.round(basePrice).toLocaleString('en-IN')}) is near the bottom of ${valid.length} genuine snapshots; next forecast is ₹${predictedPrice.toLocaleString('en-IN')}.`;
  }

  const { baseValue, phi } = computeExactTreeShapBoosted(xgbModel, feat);
  const shapBasePriceInr = Number((baseValue * basePrice).toFixed(2));
  const contributions = XGB_FEATURE_NAMES.map((name, idx) => {
    const inrImpact = Number((phi[idx] * basePrice).toFixed(2));
    return {
      feature: name,
      value: Number(feat[idx].toFixed(4)),
      shapValueInr: inrImpact,
      direction: inrImpact >= 0 ? 'increases_price' : 'decreases_price',
    };
  })
    .sort((a, b) => Math.abs(b.shapValueInr) - Math.abs(a.shapValueInr))
    .slice(0, 6);

  return {
    forecastAvailable: true,
    requiredPoints: MIN_HISTORY_POINTS_FOR_FORECAST,
    currentPoints: valid.length,
    currentPriceInr: Math.round(basePrice),
    predictedPriceInr: predictedPrice,
    expectedDeltaInr: expectedDelta,
    expectedDeltaPct: expectedPct,
    recommendation,
    headline,
    reason,
    shapMethod: 'exact_treeshap',
    shapBasePriceInr,
    shapContributions: contributions,
    runtimeSource: usedTransformersSbert ? 'transformers-js-node' : 'node-ml-engine',
    modelName: 'Gradient-Boosted Price Regressor (Trained on Indian Price Series) + Exact TreeSHAP',
  };
}
