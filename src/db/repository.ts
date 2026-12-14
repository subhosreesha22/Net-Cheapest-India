import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db, isSqlConfigured } from './index.ts';
import {
  users,
  products,
  retailerPrices,
  priceHistory,
  watchlists,
  alertNotifications,
  mlEvaluationRuns,
} from './schema.ts';
import {
  canonicalStoreNameFromId,
  extractCanonicalProductIdentity,
  normalizeStoreId,
  scoreCanonicalProductMatch,
} from '../engine/canonicalProduct.js';
import { isValidRetailerProductUrl } from '../services/priceVerifier.js';

export function buildCanonicalKey(title: string, brand = ''): string {
  try {
    const identity = extractCanonicalProductIdentity(title, brand);
    if (identity?.canonicalKey) {
      return identity.canonicalKey.slice(0, 120);
    }
  } catch {
    // Fallback below
  }
  const combined = `${brand} ${title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return combined.slice(0, 120) || 'product';
}

export async function getFreshCanonicalOffers(
  canonicalKey: string,
  maxAgeMs = 20 * 60 * 1000
): Promise<{
  productId: number | null;
  offers: Array<{
    storeId: string;
    storeName: string;
    matchedTitle: string;
    price: number;
    url: string;
    matchScore: number;
    mlMatchConfidence: number;
    checkedAt: string;
    source: string;
  }>;
}> {
  if (!isSqlConfigured() || !canonicalKey) {
    return { productId: null, offers: [] };
  }
  try {
    const found = await db
      .select()
      .from(products)
      .where(eq(products.canonicalKey, canonicalKey.slice(0, 120)))
      .limit(1);
    if (!found.length) {
      return { productId: null, offers: [] };
    }
    const productRow = found[0];
    const cutoff = new Date(Date.now() - Math.max(60_000, maxAgeMs));
    const rows = await db
      .select()
      .from(retailerPrices)
      .where(and(eq(retailerPrices.productId, productRow.id), gte(retailerPrices.lastCheckedAt, cutoff)))
      .orderBy(retailerPrices.priceInr);

    const offers = rows
      .filter((r) => {
        if (!Number.isFinite(r.priceInr) || r.priceInr < 50 || r.priceInr > 2_000_000) return false;
        const normId = normalizeStoreId(r.storeId || r.storeName);
        if (!isValidRetailerProductUrl(r.productUrl || '', normId).valid) return false;
        if (r.matchedTitle && productRow.title) {
          const score = scoreCanonicalProductMatch(productRow.title, r.matchedTitle, {
            brandHint: productRow.brand || '',
          });
          if (score < 0.55) return false;
        }
        return true;
      })
      .map((r) => {
        const normId = normalizeStoreId(r.storeId || r.storeName);
        return {
          storeId: normId || r.storeId,
          storeName: canonicalStoreNameFromId(normId || r.storeId, r.storeName),
          matchedTitle: r.matchedTitle || productRow.title,
          price: r.priceInr,
          url: r.productUrl,
          priceVerified: true,
          inStock: true,
          matchScore: Number(r.matchScore || 0.8),
          mlMatchConfidence: Number(r.mlMatchConfidence || 0),
          checkedAt: new Date(r.lastCheckedAt).toISOString(),
          source: 'canonical_db',
        };
      });

    return { productId: productRow.id, offers };
  } catch {
    return { productId: null, offers: [] };
  }
}

export async function getOrCreateUser(uid: string, email: string, displayName = '') {
  if (!isSqlConfigured()) return null;
  const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  if (existing.length > 0) {
    return existing[0];
  }
  const inserted = await db
    .insert(users)
    .values({
      uid,
      email: email || `${uid}@users.local`,
      displayName: displayName || '',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email: email || `${uid}@users.local`,
        displayName: displayName || '',
      },
    })
    .returning();
  return inserted[0] || null;
}

export async function upsertProductWithPrices(params: {
  canonicalKey?: string;
  title: string;
  brand?: string;
  category?: string;
  imageUrl?: string;
  textEmbedding?: number[] | null;
  imageEmbedding?: number[] | null;
  stores: Array<{
    storeId: string;
    storeName: string;
    matchedTitle: string;
    price: number;
    url: string;
    priceVerified?: boolean;
    inStock?: boolean;
    verificationSource?: string;
    matchScore?: number;
    mlMatchConfidence?: number;
    shapExplanation?: unknown;
  }>;
  source?: string;
}) {
  if (!isSqlConfigured()) return null;

  const canonicalKey = (params.canonicalKey || buildCanonicalKey(params.title, params.brand || '')).slice(0, 120);
  const now = new Date();

  const existing = await db
    .select()
    .from(products)
    .where(eq(products.canonicalKey, canonicalKey))
    .limit(1);

  let productRow = existing[0] || null;

  const validTextEmb =
    Array.isArray(params.textEmbedding) && params.textEmbedding.length === 384
      ? params.textEmbedding
      : undefined;
  const validImageEmb =
    Array.isArray(params.imageEmbedding) && params.imageEmbedding.length === 512
      ? params.imageEmbedding
      : undefined;

  if (!productRow) {
    const inserted = await db
      .insert(products)
      .values({
        canonicalKey,
        title: params.title.slice(0, 240),
        brand: (params.brand || '').slice(0, 80),
        category: (params.category || 'Shopping').slice(0, 80),
        imageUrl: (params.imageUrl || '').slice(0, 500),
        textEmbedding: validTextEmb,
        imageEmbedding: validImageEmb,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: products.canonicalKey,
        set: {
          title: params.title.slice(0, 240),
          brand: (params.brand || '').slice(0, 80),
          category: (params.category || 'Shopping').slice(0, 80),
          updatedAt: now,
          ...(validTextEmb ? { textEmbedding: validTextEmb } : {}),
          ...(validImageEmb ? { imageEmbedding: validImageEmb } : {}),
        },
      })
      .returning();
    productRow = inserted[0];
  } else {
    const updated = await db
      .update(products)
      .set({
        updatedAt: now,
        ...(params.imageUrl && !productRow.imageUrl ? { imageUrl: params.imageUrl.slice(0, 500) } : {}),
        ...(validTextEmb ? { textEmbedding: validTextEmb } : {}),
        ...(validImageEmb ? { imageEmbedding: validImageEmb } : {}),
      })
      .where(eq(products.id, productRow.id))
      .returning();
    productRow = updated[0] || productRow;
  }

  if (!productRow) return null;

  const verifiedStoresToSave = params.stores.filter((store) => {
    if (!store || store.priceVerified === false || store.inStock === false) return false;
    if (!store.url || !Number.isFinite(store.price) || store.price < 50 || store.price > 2_000_000) return false;
    const normStoreId = normalizeStoreId(store.storeId || store.storeName) || store.storeId;
    return isValidRetailerProductUrl(store.url, normStoreId).valid;
  });

  for (const store of verifiedStoresToSave) {
    const normStoreId = normalizeStoreId(store.storeId || store.storeName) || store.storeId;
    const normStoreName = canonicalStoreNameFromId(normStoreId, store.storeName);
    await db
      .insert(retailerPrices)
      .values({
        productId: productRow.id,
        storeId: normStoreId.slice(0, 80),
        storeName: normStoreName.slice(0, 80),
        matchedTitle: (store.matchedTitle || params.title).slice(0, 240),
        priceInr: Math.round(store.price),
        productUrl: store.url.slice(0, 1000),
        matchScore: Number(store.matchScore || 0),
        mlMatchConfidence: Number(store.mlMatchConfidence || 0),
        shapExplanationJson: store.shapExplanation ? JSON.stringify(store.shapExplanation) : '',
        lastCheckedAt: now,
      })
      .onConflictDoUpdate({
        target: [retailerPrices.productId, retailerPrices.storeId, retailerPrices.productUrl],
        set: {
          storeName: normStoreName.slice(0, 80),
          matchedTitle: (store.matchedTitle || params.title).slice(0, 240),
          priceInr: Math.round(store.price),
          matchScore: Number(store.matchScore || 0),
          mlMatchConfidence: Number(store.mlMatchConfidence || 0),
          shapExplanationJson: store.shapExplanation ? JSON.stringify(store.shapExplanation) : '',
          lastCheckedAt: now,
        },
      });
  }

  // Record a genuine lowest-price snapshot into price_history ONLY from verified in-stock offers
  if (verifiedStoresToSave.length > 0) {
    const cheapest = [...verifiedStoresToSave].sort((a, b) => a.price - b.price)[0];
    const recent = await db
      .select()
      .from(priceHistory)
      .where(eq(priceHistory.productId, productRow.id))
      .orderBy(desc(priceHistory.recordedAt))
      .limit(1);

    const lastSnap = recent[0];
    const forceSnapshot = params.source === 'manual_snapshot' || params.source === 'scheduled_tracker';
    const elapsedMs = lastSnap ? now.getTime() - new Date(lastSnap.recordedAt).getTime() : Infinity;
    const priceChanged = !lastSnap || lastSnap.priceInr !== Math.round(cheapest.price);

    if (forceSnapshot || priceChanged || elapsedMs > 30 * 1000) {
      await db.insert(priceHistory).values({
        productId: productRow.id,
        storeName: cheapest.storeName.slice(0, 80),
        priceInr: Math.round(cheapest.price),
        source: params.source || 'live_lookup',
        recordedAt: now,
      });
    }
  }

  return productRow;
}

export async function getGenuinePriceHistoryByProductId(productId: number, limit = 90) {
  if (!isSqlConfigured() || !productId) return [];
  const rows = await db
    .select()
    .from(priceHistory)
    .where(eq(priceHistory.productId, productId))
    .orderBy(desc(priceHistory.recordedAt))
    .limit(limit);

  return rows.reverse().map((r) => {
    const dt = new Date(r.recordedAt);
    return {
      id: r.id,
      price: r.priceInr,
      storeName: r.storeName,
      source: r.source,
      recordedAt: dt.toISOString(),
      month: dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
    };
  });
}

export async function getGenuinePriceHistoryByTitle(title: string, brand = '', limit = 90) {
  if (!isSqlConfigured()) return { productId: null, history: [] };
  const canonicalKey = buildCanonicalKey(title, brand);
  const found = await db
    .select()
    .from(products)
    .where(eq(products.canonicalKey, canonicalKey))
    .limit(1);
  if (!found.length) return { productId: null, history: [] };
  const history = await getGenuinePriceHistoryByProductId(found[0].id, limit);
  return { productId: found[0].id, history };
}

export async function findSimilarProductsByTextVector(embedding: number[], limit = 6) {
  if (!isSqlConfigured() || !Array.isArray(embedding) || embedding.length !== 384) {
    return [];
  }
  const vectorLiteral = `[${embedding.map((v) => Number(v).toFixed(6)).join(',')}]`;
  const rows = await db
    .select({
      id: products.id,
      canonicalKey: products.canonicalKey,
      title: products.title,
      brand: products.brand,
      category: products.category,
      imageUrl: products.imageUrl,
      distance: sql<number>`${products.textEmbedding} <=> ${vectorLiteral}::vector`,
    })
    .from(products)
    .where(sql`${products.textEmbedding} IS NOT NULL`)
    .orderBy(sql`${products.textEmbedding} <=> ${vectorLiteral}::vector`)
    .limit(limit);

  const enriched = [];
  for (const row of rows) {
    const prices = await db
      .select()
      .from(retailerPrices)
      .where(eq(retailerPrices.productId, row.id))
      .orderBy(retailerPrices.priceInr)
      .limit(3);
    enriched.push({
      id: row.id,
      title: row.title,
      brand: row.brand,
      category: row.category,
      imageUrl: row.imageUrl,
      similarity: Math.max(0, Math.min(1, Number((1 - Number(row.distance || 0)).toFixed(4)))),
      lowestPrice: prices[0]?.priceInr || null,
      lowestStore: prices[0]?.storeName || null,
      lowestUrl: prices[0]?.productUrl || null,
    });
  }
  return enriched;
}

export async function findSimilarProductsByImageVector(embedding: number[], limit = 6) {
  if (!isSqlConfigured() || !Array.isArray(embedding) || embedding.length !== 512) {
    return [];
  }
  const vectorLiteral = `[${embedding.map((v) => Number(v).toFixed(6)).join(',')}]`;
  const rows = await db
    .select({
      id: products.id,
      title: products.title,
      brand: products.brand,
      category: products.category,
      imageUrl: products.imageUrl,
      distance: sql<number>`${products.imageEmbedding} <=> ${vectorLiteral}::vector`,
    })
    .from(products)
    .where(sql`${products.imageEmbedding} IS NOT NULL`)
    .orderBy(sql`${products.imageEmbedding} <=> ${vectorLiteral}::vector`)
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    brand: row.brand,
    category: row.category,
    imageUrl: row.imageUrl,
    similarity: Math.max(0, Math.min(1, Number((1 - Number(row.distance || 0)).toFixed(4)))),
  }));
}

export async function getUserWatchlists(userId: number) {
  if (!isSqlConfigured()) return [];
  return db
    .select()
    .from(watchlists)
    .where(eq(watchlists.userId, userId))
    .orderBy(desc(watchlists.createdAt));
}

export async function upsertUserWatchlist(params: {
  userId: number;
  title: string;
  brand?: string;
  targetPriceInr: number;
  currentPriceInr: number;
  lowestPriceInr: number;
  lowestStore?: string;
  productUrl?: string;
  notifyEmail?: string;
  emailEnabled?: boolean;
  browserNotifyEnabled?: boolean;
}) {
  if (!isSqlConfigured()) return null;
  const canonicalKey = buildCanonicalKey(params.title, params.brand || '');
  const prod = await db
    .select()
    .from(products)
    .where(eq(products.canonicalKey, canonicalKey))
    .limit(1);

  const alertTriggered = params.lowestPriceInr > 0 && params.lowestPriceInr <= params.targetPriceInr;
  const now = new Date();

  const result = await db
    .insert(watchlists)
    .values({
      userId: params.userId,
      productId: prod[0]?.id ?? null,
      canonicalKey,
      title: params.title.slice(0, 240),
      brand: (params.brand || '').slice(0, 80),
      targetPriceInr: Math.max(1, Math.round(params.targetPriceInr)),
      currentPriceInr: Math.max(1, Math.round(params.currentPriceInr)),
      lowestPriceInr: Math.max(1, Math.round(params.lowestPriceInr)),
      lowestStore: (params.lowestStore || '').slice(0, 80),
      productUrl: (params.productUrl || '').slice(0, 1000),
      notifyEmail: (params.notifyEmail || '').slice(0, 160),
      emailEnabled: params.emailEnabled ?? true,
      browserNotifyEnabled: params.browserNotifyEnabled ?? true,
      alertTriggered,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [watchlists.userId, watchlists.canonicalKey],
      set: {
        targetPriceInr: Math.max(1, Math.round(params.targetPriceInr)),
        currentPriceInr: Math.max(1, Math.round(params.currentPriceInr)),
        lowestPriceInr: Math.max(1, Math.round(params.lowestPriceInr)),
        lowestStore: (params.lowestStore || '').slice(0, 80),
        productUrl: (params.productUrl || '').slice(0, 1000),
        notifyEmail: (params.notifyEmail || '').slice(0, 160),
        emailEnabled: params.emailEnabled ?? true,
        browserNotifyEnabled: params.browserNotifyEnabled ?? true,
        alertTriggered,
        updatedAt: now,
      },
    })
    .returning();

  return result[0] || null;
}

export async function updateUserWatchlistTarget(
  userId: number,
  watchlistId: number,
  updates: {
    targetPriceInr?: number;
    emailEnabled?: boolean;
    browserNotifyEnabled?: boolean;
    notifyEmail?: string;
  }
) {
  if (!isSqlConfigured()) return null;
  const existing = await db
    .select()
    .from(watchlists)
    .where(and(eq(watchlists.id, watchlistId), eq(watchlists.userId, userId)))
    .limit(1);
  if (!existing.length) return null;

  const item = existing[0];
  const nextTarget =
    updates.targetPriceInr !== undefined
      ? Math.max(1, Math.round(updates.targetPriceInr))
      : item.targetPriceInr;
  const alertTriggered = item.lowestPriceInr <= nextTarget;

  const updated = await db
    .update(watchlists)
    .set({
      targetPriceInr: nextTarget,
      emailEnabled: updates.emailEnabled ?? item.emailEnabled,
      browserNotifyEnabled: updates.browserNotifyEnabled ?? item.browserNotifyEnabled,
      notifyEmail: updates.notifyEmail !== undefined ? updates.notifyEmail.slice(0, 160) : item.notifyEmail,
      alertTriggered,
      updatedAt: new Date(),
    })
    .where(and(eq(watchlists.id, watchlistId), eq(watchlists.userId, userId)))
    .returning();

  return updated[0] || null;
}

export async function deleteUserWatchlist(userId: number, watchlistId: number) {
  if (!isSqlConfigured()) return false;
  const deleted = await db
    .delete(watchlists)
    .where(and(eq(watchlists.id, watchlistId), eq(watchlists.userId, userId)))
    .returning();
  return deleted.length > 0;
}

export async function getAllActiveWatchlists(limit = 50) {
  if (!isSqlConfigured()) return [];
  return db
    .select({
      watchlist: watchlists,
      userEmail: users.email,
      userName: users.displayName,
    })
    .from(watchlists)
    .innerJoin(users, eq(watchlists.userId, users.id))
    .orderBy(desc(watchlists.updatedAt))
    .limit(limit);
}

export async function recordWatchlistRefresh(params: {
  watchlistId: number;
  lowestPriceInr: number;
  lowestStore: string;
  productUrl: string;
  alertTriggered: boolean;
  alertSent?: boolean;
}) {
  if (!isSqlConfigured()) return null;
  const now = new Date();
  const updated = await db
    .update(watchlists)
    .set({
      lowestPriceInr: Math.round(params.lowestPriceInr),
      lowestStore: params.lowestStore.slice(0, 80),
      productUrl: params.productUrl.slice(0, 1000),
      alertTriggered: params.alertTriggered,
      ...(params.alertSent ? { lastAlertSentAt: now } : {}),
      updatedAt: now,
    })
    .where(eq(watchlists.id, params.watchlistId))
    .returning();
  return updated[0] || null;
}

export async function logAlertNotification(params: {
  watchlistId: number;
  userId: number;
  channel: 'email' | 'browser';
  triggeredPriceInr: number;
  targetPriceInr: number;
  storeName: string;
  status: string;
  message: string;
}) {
  if (!isSqlConfigured()) return null;
  const inserted = await db
    .insert(alertNotifications)
    .values({
      watchlistId: params.watchlistId,
      userId: params.userId,
      channel: params.channel,
      triggeredPriceInr: Math.round(params.triggeredPriceInr),
      targetPriceInr: Math.round(params.targetPriceInr),
      storeName: params.storeName.slice(0, 80),
      status: params.status.slice(0, 40),
      message: params.message.slice(0, 400),
    })
    .returning();
  return inserted[0] || null;
}

export async function getUserAlertNotifications(userId: number, limit = 25) {
  if (!isSqlConfigured()) return [];
  return db
    .select()
    .from(alertNotifications)
    .where(eq(alertNotifications.userId, userId))
    .orderBy(desc(alertNotifications.createdAt))
    .limit(limit);
}

export async function saveMlEvaluationRun(params: {
  modelSuite: string;
  runtimeSource: string;
  datasetSamples: number;
  rfAccuracy: number;
  rfPrecision: number;
  rfRecall: number;
  rfF1: number;
  confusionMatrix: unknown;
  xgbMae: number;
  xgbRmse: number;
  xgbR2: number;
  featureImportance: unknown;
}) {
  if (!isSqlConfigured()) return null;
  const inserted = await db
    .insert(mlEvaluationRuns)
    .values({
      modelSuite: params.modelSuite.slice(0, 120),
      runtimeSource: params.runtimeSource.slice(0, 60),
      datasetSamples: Math.round(params.datasetSamples),
      rfAccuracy: Number(params.rfAccuracy),
      rfPrecision: Number(params.rfPrecision),
      rfRecall: Number(params.rfRecall),
      rfF1: Number(params.rfF1),
      confusionMatrixJson: JSON.stringify(params.confusionMatrix),
      xgbMae: Number(params.xgbMae),
      xgbRmse: Number(params.xgbRmse),
      xgbR2: Number(params.xgbR2),
      featureImportanceJson: JSON.stringify(params.featureImportance),
    })
    .returning();
  return inserted[0] || null;
}

export async function getRecentCatalogStats() {
  if (!isSqlConfigured()) {
    return { trackedProducts: 0, genuineSnapshots: 0, storedEmbeddings: 0 };
  }
  const [prodCount] = await db.select({ count: sql<number>`count(*)::int` }).from(products);
  const [histCount] = await db.select({ count: sql<number>`count(*)::int` }).from(priceHistory);
  const [embCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(products)
    .where(sql`${products.textEmbedding} IS NOT NULL`);

  return {
    trackedProducts: prodCount?.count || 0,
    genuineSnapshots: histCount?.count || 0,
    storedEmbeddings: embCount?.count || 0,
  };
}
