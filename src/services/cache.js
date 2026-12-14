import Redis from 'ioredis';

const MAX_LOCAL_ENTRIES = 400;
const localCache = new Map();

let redisClient = null;
let redisReady = false;
let cacheHits = 0;
let cacheMisses = 0;

function initRedis() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return;

  try {
    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 2500,
      lazyConnect: true,
      enableOfflineQueue: false,
    });

    redisClient.on('ready', () => {
      redisReady = true;
    });
    redisClient.on('error', () => {
      redisReady = false;
    });
    redisClient.on('end', () => {
      redisReady = false;
    });

    redisClient.connect().catch(() => {
      redisReady = false;
    });
  } catch {
    redisClient = null;
    redisReady = false;
  }
}

initRedis();

function pruneLocalCache() {
  if (localCache.size < MAX_LOCAL_ENTRIES) return;
  const oldestKey = localCache.keys().next().value;
  if (oldestKey !== undefined) {
    localCache.delete(oldestKey);
  }
}

export async function cacheGet(key) {
  if (redisClient && redisReady) {
    try {
      const raw = await redisClient.get(key);
      if (raw) {
        cacheHits += 1;
        return JSON.parse(raw);
      }
      cacheMisses += 1;
      return null;
    } catch {
      // Fall back to local cache seamlessly
    }
  }

  const entry = localCache.get(key);
  if (!entry) {
    cacheMisses += 1;
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    localCache.delete(key);
    cacheMisses += 1;
    return null;
  }
  cacheHits += 1;
  return entry.value;
}

export async function cacheSet(key, value, ttlSeconds = 1800) {
  if (redisClient && redisReady) {
    try {
      await redisClient.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch {
      // Fall back to local cache
    }
  }
  pruneLocalCache();
  localCache.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

export async function cacheDel(key) {
  if (redisClient && redisReady) {
    try {
      await redisClient.del(key);
    } catch {
      // Ignore delete error
    }
  }
  localCache.delete(key);
}

export function getCacheStats() {
  return {
    backend: redisReady ? 'redis' : 'memory-lru',
    redisConfigured: Boolean(process.env.REDIS_URL),
    redisConnected: redisReady,
    hits: cacheHits,
    misses: cacheMisses,
    localEntries: localCache.size,
  };
}
