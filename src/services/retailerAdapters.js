import {
  canonicalStoreNameFromId,
  decodeHtmlEntities,
  extractCanonicalProductIdentity,
  getTargetRetailersForCategory,
  hasSpecificModelToken,
  normalizeBrandAndAccents,
  scoreCanonicalProductMatch,
} from '../engine/canonicalProduct.js';
import { safeExternalFetch } from './networkGuard.js';
import { STORE_DOMAIN_ALLOWLIST, isValidRetailerProductUrl } from './priceVerifier.js';

const STORE_COOLDOWN_UNTIL = new Map();
const STORE_COOLDOWN_MS = 90 * 1000;

function isStoreInCooldown(storeId) {
  const until = STORE_COOLDOWN_UNTIL.get(storeId);
  if (!until) return false;
  if (Date.now() >= until) {
    STORE_COOLDOWN_UNTIL.delete(storeId);
    return false;
  }
  return true;
}

function recordStoreCooldown(storeId, status) {
  if (storeId && (status === 'blocked' || status === 'rate_limited')) {
    STORE_COOLDOWN_UNTIL.set(storeId, Date.now() + STORE_COOLDOWN_MS);
  }
}

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-IN,en;q=0.9',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeImageUrl(rawUrl) {
  const s = decodeHtmlEntities(String(rawUrl || '')).trim();
  if (!s) return '';
  if (s.startsWith('//')) return `https:${s}`;
  return /^https?:\/\//i.test(s) ? s : '';
}

function parseSellingINR(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 50 && raw <= 2000000 ? Math.round(raw) : 0;
  }
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return 0;
  // Never parse EMI, monthly installment, cashback, or discount-off strings as selling price
  if (/\/\s*mo|per\s*month|\bemi\b|cashback|save\s*₹|\boff\b|m\.?r\.?p\.?\s*:/i.test(s)) {
    return 0;
  }
  const m = s.match(/([0-9]{1,3}(?:,[0-9]{2,3})+|\d+)(?:\.(\d{1,2}))?/);
  if (!m) return 0;
  const val = Math.round(parseFloat(m[1].replace(/,/g, '')));
  return Number.isFinite(val) && val >= 50 && val <= 2000000 ? val : 0;
}

/**
 * Reliable HTTP fetch with timeout, 1 retry on transient failure, and explicit status classification.
 */
async function fetchWithRetry(url, options = {}) {
  const { timeoutMs = 5500, retries = 1, headers = {}, expectJson = false, allowedDomains = null } = options;
  let lastStatus = 0;
  let lastReason = '';

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) {
      await sleep(280 + attempt * 220);
    }
    try {
      const { response: res } = await safeExternalFetch(url, {
        allowedDomains,
        maxRedirects: 3,
        timeoutMs,
        headers: {
          ...BROWSER_HEADERS,
          ...(expectJson ? { Accept: 'application/json, text/plain, */*' } : { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }),
          ...headers,
        },
      });
      lastStatus = res.status;
      if (res.status === 429) {
        return { ok: false, status: 'rate_limited', httpStatus: 429, reason: 'Rate limited (HTTP 429)' };
      }
      if (res.status === 403 || res.status === 401) {
        return { ok: false, status: 'blocked', httpStatus: res.status, reason: `Store blocked request (HTTP ${res.status})` };
      }
      if (res.status >= 500 && attempt < retries) {
        lastReason = `Upstream HTTP ${res.status}`;
        continue;
      }
      if (!res.ok) {
        return { ok: false, status: 'error', httpStatus: res.status, reason: `HTTP ${res.status}` };
      }
      if (expectJson) {
        const json = await res.json().catch(() => null);
        if (!json) {
          return { ok: false, status: 'blocked', httpStatus: res.status, reason: 'Non-JSON or challenge response' };
        }
        return { ok: true, status: 'ok', httpStatus: res.status, json };
      }
      const html = await res.text();
      const isCaptcha =
        html.length < 55000 &&
        /enter the characters you see below|robot check|validatecaptcha|verify you are human|are you a human|access denied|akamai/i.test(
          html
        ) &&
        !/data-component-type="s-search-result"|data-id="[A-Z0-9]{8,}"|window\.__myx/i.test(html);
      if (isCaptcha) {
        return { ok: false, status: 'blocked', httpStatus: res.status, reason: 'Anti-bot challenge page' };
      }
      return { ok: true, status: 'ok', httpStatus: res.status, html };
    } catch (err) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError' || /timeout|aborted/i.test(String(err?.message || ''));
      lastReason = isTimeout ? 'Request timed out' : (err?.message || 'Network error');
      if (attempt >= retries) {
        return { ok: false, status: isTimeout ? 'timeout' : 'error', httpStatus: lastStatus, reason: lastReason };
      }
    }
  }
  return { ok: false, status: 'error', httpStatus: lastStatus, reason: lastReason || 'Request failed' };
}

function enrichFlipkartTitleWithSlugBrand(title, urlPath) {
  if (!title || !urlPath) return title || '';
  const slugMatch = String(urlPath).match(/^(?:https?:\/\/[^/]+)?\/([^/?#]+)\/p\/itm/i);
  if (!slugMatch) return title;
  const slugWords = slugMatch[1].toLowerCase().split('-').filter((w) => w.length >= 2);
  const titleWords = normalizeBrandAndAccents(title).replace(/[^a-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!slugWords.length || !titleWords.length) return title;
  const idx = slugWords.indexOf(titleWords[0]);
  if (idx > 0 && idx <= 3) {
    const leadingBrandWords = slugWords.slice(0, idx).filter((w) => !titleWords.includes(w));
    if (leadingBrandWords.length > 0) {
      return `${leadingBrandWords.join(' ').toUpperCase()} ${title}`;
    }
  }
  return title;
}

function selectBestCandidate(cards, targetTitle, brandHint, referencePrice = 0, visualOnlyMode = false) {
  const verified = [];
  const unavailable = [];
  const minPrice = referencePrice > 300 ? referencePrice * 0.3 : 50;
  const maxPrice = referencePrice > 300 ? referencePrice * 2.2 : 2000000;

  for (const card of cards) {
    if (!card || !card.title || !card.url) continue;
    const urlCheck = isValidRetailerProductUrl(card.url, card.storeId || '');
    if (!urlCheck.valid) continue;

    let score = 0;
    if (visualOnlyMode) {
      if (!card.imageUrl) continue;
      const brandWord = normalizeBrandAndAccents(brandHint || targetTitle).split(/\s+/)[0] || '';
      if (brandWord && !normalizeBrandAndAccents(card.title).includes(brandWord)) continue;
      score = 0.75;
    } else {
      score = scoreCanonicalProductMatch(targetTitle, card.title, { brandHint });
      if (score < 0.62) continue;
    }

    if (card.inStock === false) {
      unavailable.push({ ...card, url: urlCheck.url, matchScore: score, inStock: false, reason: 'Out of stock' });
      continue;
    }
    if (!card.price || card.price < minPrice || card.price > maxPrice) {
      if (!card.price) {
        unavailable.push({ ...card, url: urlCheck.url, matchScore: score, inStock: true, reason: 'Selling price unavailable' });
      }
      continue;
    }
    verified.push({ ...card, url: urlCheck.url, matchScore: score, inStock: true, priceVerified: true });
  }

  verified.sort((a, b) => b.matchScore - a.matchScore || a.price - b.price);
  unavailable.sort((a, b) => b.matchScore - a.matchScore);
  return {
    verified: visualOnlyMode ? verified.slice(0, 6) : verified.slice(0, 2),
    unavailable: unavailable.slice(0, 1),
  };
}

/**
 * Parse Amazon.in search result HTML cards strictly separating selling price from MRP/EMI.
 */
export function parseAmazonSearchHtml(html) {
  const cards = [];
  const seenAsins = new Set();
  const parts = String(html || '').split(/data-component-type="s-search-result"/i);
  for (let i = 1; i < parts.length && i <= 24; i += 1) {
    const prevTail = parts[i - 1] ? parts[i - 1].slice(-340) : '';
    if (/AdHolder/i.test(prevTail)) continue;

    const chunk = parts[i].slice(0, 13000);
    if (/>\s*Sponsored\s*</i.test(chunk.slice(0, 4800)) || /\/sspa\/click/i.test(chunk.slice(0, 4800))) {
      continue;
    }

    const asinAttr = prevTail.match(/data-asin="([A-Z0-9]{10})"/i);
    const dpMatch = chunk.slice(0, 6500).match(/href="([^"]*?\/dp\/([A-Z0-9]{10})[^"]*)"/i);
    const asin = (asinAttr && asinAttr[1]) || (dpMatch && dpMatch[2]) || '';
    if (!asin || seenAsins.has(asin)) continue;
    seenAsins.add(asin);

    const h2Parts = [];
    const h2Regex = /<h2[^>]*>([\s\S]*?)<\/h2>/gi;
    let h2m;
    while ((h2m = h2Regex.exec(chunk.slice(0, 8000))) !== null && h2Parts.length < 3) {
      const cleaned = decodeHtmlEntities(h2m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      if (cleaned && cleaned.length >= 2) h2Parts.push(cleaned);
    }
    let title = h2Parts.join(' ').trim();
    if (title.length < 8) {
      const altM =
        chunk.slice(0, 6000).match(/class="[^"]*s-image[^"]*"[^>]*alt="([^"]{8,240})"/i) ||
        chunk.slice(0, 6000).match(/alt="([^"]{8,240})"[^>]*class="[^"]*s-image[^"]*"/i);
      if (altM) title = decodeHtmlEntities(altM[1]);
    }
    if (!title) continue;

    const imgM =
      chunk.slice(0, 6500).match(/class="[^"]*s-image[^"]*"[^>]*src="(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+)"/i) ||
      chunk.slice(0, 6500).match(/src="(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+)"/i);
    const imageUrl = normalizeImageUrl(imgM ? imgM[1] : '');

    // Strip strikethrough MRP blocks (.a-text-price) before reading selling price!
    const withoutMrp = chunk.replace(/<span[^>]*class="[^"]*a-text-price[^"]*"[^>]*>[\s\S]*?<\/span>\s*<\/span>/gi, ' ');
    const priceM =
      withoutMrp.match(/<span[^>]*class="[^"]*a-price-whole[^"]*"[^>]*>([0-9,]+)/i) ||
      withoutMrp.match(/<span[^>]*class="a-price(?:\s+[^"]*)?"[^>]*>[\s\S]{0,160}?<span[^>]*class="a-offscreen"[^>]*>[^0-9]*([0-9,]+)/i);
    const price = priceM ? parseSellingINR(priceM[1]) : 0;

    const outOfStock = /currently unavailable|temporarily out of stock/i.test(chunk.slice(0, 9000));
    cards.push({
      storeId: 'amazon',
      storeName: 'Amazon.in',
      title,
      url: `https://www.amazon.in/dp/${asin}`,
      price,
      imageUrl,
      inStock: !outOfStock,
    });
  }
  return cards;
}

/**
 * Parse Myntra embedded JSON (`window.__myx = {...}`) from Myntra search HTML.
 */
export function parseMyntraSearchHtml(html) {
  const cards = [];
  const str = String(html || '');
  const marker = 'window.__myx = ';
  const idx = str.indexOf(marker);
  if (idx !== -1) {
    const tail = str.slice(idx + marker.length);
    const endIdx = tail.indexOf('</script>');
    if (endIdx > 10) {
      let jsonStr = tail.slice(0, endIdx).trim().replace(/;\s*$/, '');
      try {
        const parsed = JSON.parse(jsonStr);
        const products = parsed?.searchData?.results?.products || [];
        for (const p of products) {
          const brand = String(p?.brand || '').trim();
          const name = String(p?.productName || p?.product || '').trim();
          const title = brand && !name.toLowerCase().includes(brand.toLowerCase().split(' ')[0])
            ? `${brand} ${name}`
            : name;
          // Use selling price (p.price), NEVER p.mrp!
          const price = parseSellingINR(p?.price);
          const landing = String(p?.landingPageUrl || '').trim();
          const productId = String(p?.productId || '').trim();
          const url = landing
            ? landing.startsWith('http')
              ? landing
              : `https://www.myntra.com/${landing.replace(/^\/+/, '')}`
            : productId
              ? `https://www.myntra.com/product/${productId}/buy`
              : '';
          const imageUrl = normalizeImageUrl(p?.searchImage || p?.images?.[0]?.src || '');
          const inStock = Array.isArray(p?.inventoryInfo)
            ? p.inventoryInfo.some((inv) => inv?.available !== false && Number(inv?.inventory ?? 1) > 0)
            : true;
          if (title && url) {
            cards.push({
              storeId: 'myntra',
              storeName: 'Myntra',
              title,
              url,
              price,
              imageUrl,
              inStock,
            });
          }
        }
      } catch {
        // Fall through to regex fallback
      }
    }
  }
  return cards;
}

async function fetchAmazonOffer(queries, targetTitle, brandHint, referencePrice, visualOnlyMode = false) {
  const checkedAt = new Date().toISOString();
  let lastFail = null;
  for (const q of queries.slice(0, 2)) {
    const res = await fetchWithRetry(`https://www.amazon.in/s?k=${encodeURIComponent(q)}`, {
      timeoutMs: 5500,
      retries: 1,
    });
    if (!res.ok) {
      lastFail = res;
      if (res.status === 'blocked' || res.status === 'rate_limited') break;
      continue;
    }
    const cards = parseAmazonSearchHtml(res.html);
    const { verified, unavailable } = selectBestCandidate(cards, targetTitle, brandHint, referencePrice, visualOnlyMode);
    if (verified.length > 0) {
      return { storeId: 'amazon', storeName: 'Amazon.in', status: 'verified', offers: verified, unavailableOffers: unavailable, reason: 'Verified live from Amazon.in', checkedAt };
    }
    if (unavailable.length > 0) {
      return { storeId: 'amazon', storeName: 'Amazon.in', status: unavailable[0].inStock === false ? 'out_of_stock' : 'price_unavailable', offers: [], unavailableOffers: unavailable, reason: unavailable[0].reason, checkedAt };
    }
  }
  if (lastFail) {
    return { storeId: 'amazon', storeName: 'Amazon.in', status: lastFail.status, offers: [], unavailableOffers: [], reason: lastFail.reason, checkedAt };
  }
  return { storeId: 'amazon', storeName: 'Amazon.in', status: 'not_found', offers: [], unavailableOffers: [], reason: 'No exact match found', checkedAt };
}

async function fetchFlipkartOffer(queries, targetTitle, brandHint, referencePrice, visualOnlyMode = false) {
  const checkedAt = new Date().toISOString();
  let lastFail = null;
  const attempts = queries.slice(0, 2).map((q) => ({ q, facet: '' }));
  if (brandHint && queries[0]) {
    const rest = queries[0].replace(new RegExp(`^${brandHint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'i'), '').trim();
    if (rest.length >= 3) attempts.push({ q: rest, facet: brandHint });
  }

  for (const att of attempts.slice(0, 3)) {
    let url = `https://www.flipkart.com/search?q=${encodeURIComponent(att.q)}`;
    if (att.facet) {
      url += `&p%5B%5D=${encodeURIComponent(`facets.brand[]=${att.facet}`)}`;
    }
    const res = await fetchWithRetry(url, { timeoutMs: 5500, retries: 1 });
    if (!res.ok) {
      lastFail = res;
      if (res.status === 'blocked' || res.status === 'rate_limited') break;
      continue;
    }
    const blocks = res.html.split('data-id="').slice(1, 46);
    const cards = [];
    for (const block of blocks) {
      const chunk = block.slice(0, 7200);
      const linkM = chunk.match(/href="(\/[^"?]+\/p\/itm[a-zA-Z0-9]+[^"]*)"/);
      const titleM =
        chunk.match(/title="([^"]{8,220})"/) ||
        chunk.match(/alt="([^"]{8,220})"/) ||
        chunk.match(/<div[^>]*class="[^"]*(?:KzDlHZ|wjcEIp|_4rR01T)[^"]*"[^>]*>([^<]{6,220})</i);
      if (!linkM || !titleM) continue;
      const cleanPath = decodeHtmlEntities(linkM[1]).split('&')[0];
      const productTitle = enrichFlipkartTitleWithSlugBrand(decodeHtmlEntities(titleM[1]), cleanPath);
      // Prefer explicit selling-price classes first, never MRP strikethrough classes
      const priceM =
        chunk.match(/<div[^>]*class="[^"]*(?:Nx9bqj|_30jeq3|hZ3P6w)[^"]*"[^>]*>[^0-9]*([0-9,]+)/i) ||
        chunk.match(/(?:₹|&#8377;)([0-9]{1,3}(?:,[0-9]{2,3})+|\d{2,7})/);
      const price = priceM ? parseSellingINR(priceM[1]) : 0;
      const imgM =
        chunk.match(/<img[^>]+src="(https:\/\/rukminim[0-9]\.flixcart\.com\/image\/[^"]+)"/i) ||
        chunk.match(/src="(https:\/\/[^"]+\.(?:jpeg|jpg|webp|png)[^"]*)"/i);
      const outOfStock = /currently unavailable|sold out|out of stock/i.test(chunk);
      cards.push({
        storeId: 'flipkart',
        storeName: 'Flipkart',
        title: productTitle,
        url: `https://www.flipkart.com${cleanPath}`,
        price,
        imageUrl: normalizeImageUrl(imgM ? imgM[1] : ''),
        inStock: !outOfStock,
      });
    }
    const { verified, unavailable } = selectBestCandidate(cards, targetTitle, brandHint, referencePrice, visualOnlyMode);
    if (verified.length > 0) {
      return { storeId: 'flipkart', storeName: 'Flipkart', status: 'verified', offers: verified, unavailableOffers: unavailable, reason: 'Verified live from Flipkart', checkedAt };
    }
    if (unavailable.length > 0) {
      return { storeId: 'flipkart', storeName: 'Flipkart', status: unavailable[0].inStock === false ? 'out_of_stock' : 'price_unavailable', offers: [], unavailableOffers: unavailable, reason: unavailable[0].reason, checkedAt };
    }
  }
  if (lastFail) {
    return { storeId: 'flipkart', storeName: 'Flipkart', status: lastFail.status, offers: [], unavailableOffers: [], reason: lastFail.reason, checkedAt };
  }
  return { storeId: 'flipkart', storeName: 'Flipkart', status: 'not_found', offers: [], unavailableOffers: [], reason: 'No exact match found', checkedAt };
}

async function fetchMyntraOffer(queries, targetTitle, brandHint, referencePrice) {
  const checkedAt = new Date().toISOString();
  let lastFail = null;

  for (const q of queries.slice(0, 2)) {
    const slug = q.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (!slug) continue;
    // Try Myntra HTML page (contains window.__myx JSON)
    const res = await fetchWithRetry(`https://www.myntra.com/${encodeURIComponent(slug)}`, {
      timeoutMs: 5500,
      retries: 1,
      headers: { Referer: 'https://www.myntra.com/' },
    });
    if (res.ok) {
      const cards = parseMyntraSearchHtml(res.html);
      const { verified, unavailable } = selectBestCandidate(cards, targetTitle, brandHint, referencePrice, false);
      if (verified.length > 0) {
        return { storeId: 'myntra', storeName: 'Myntra', status: 'verified', offers: verified, unavailableOffers: unavailable, reason: 'Verified live from Myntra', checkedAt };
      }
      if (unavailable.length > 0) {
        return { storeId: 'myntra', storeName: 'Myntra', status: unavailable[0].inStock === false ? 'out_of_stock' : 'price_unavailable', offers: [], unavailableOffers: unavailable, reason: unavailable[0].reason, checkedAt };
      }
    } else {
      lastFail = res;
    }

    // Fallback: Myntra gateway search JSON API
    const apiRes = await fetchWithRetry(
      `https://www.myntra.com/gateway/v2/search/${encodeURIComponent(slug)}?p=1&rows=24&o=0&plaEnabled=false`,
      {
        timeoutMs: 5000,
        retries: 0,
        expectJson: true,
        headers: { Referer: `https://www.myntra.com/${slug}` },
      }
    );
    if (apiRes.ok) {
      const products = Array.isArray(apiRes.json?.products) ? apiRes.json.products : [];
      const cards = products.map((p) => {
        const brand = String(p?.brand || '').trim();
        const name = String(p?.productName || p?.product || '').trim();
        const title = brand && !name.toLowerCase().includes(brand.toLowerCase().split(' ')[0]) ? `${brand} ${name}` : name;
        const landing = String(p?.landingPageUrl || '').trim();
        const url = landing
          ? landing.startsWith('http') ? landing : `https://www.myntra.com/${landing.replace(/^\/+/, '')}`
          : p?.productId ? `https://www.myntra.com/product/${p.productId}/buy` : '';
        const inStock = Array.isArray(p?.inventoryInfo)
          ? p.inventoryInfo.some((inv) => inv?.available !== false && Number(inv?.inventory ?? 1) > 0)
          : true;
        return {
          storeId: 'myntra',
          storeName: 'Myntra',
          title,
          url,
          price: parseSellingINR(p?.price),
          imageUrl: normalizeImageUrl(p?.searchImage || ''),
          inStock,
        };
      });
      const { verified, unavailable } = selectBestCandidate(cards, targetTitle, brandHint, referencePrice, false);
      if (verified.length > 0) {
        return { storeId: 'myntra', storeName: 'Myntra', status: 'verified', offers: verified, unavailableOffers: unavailable, reason: 'Verified live from Myntra', checkedAt };
      }
      if (unavailable.length > 0) {
        return { storeId: 'myntra', storeName: 'Myntra', status: unavailable[0].inStock === false ? 'out_of_stock' : 'price_unavailable', offers: [], unavailableOffers: unavailable, reason: unavailable[0].reason, checkedAt };
      }
      lastFail = null;
    } else if (!lastFail) {
      lastFail = apiRes;
    }
  }

  if (lastFail) {
    return { storeId: 'myntra', storeName: 'Myntra', status: lastFail.status, offers: [], unavailableOffers: [], reason: lastFail.reason, checkedAt };
  }
  return { storeId: 'myntra', storeName: 'Myntra', status: 'not_found', offers: [], unavailableOffers: [], reason: 'No exact match found', checkedAt };
}

async function fetchAjioOffer(queries, targetTitle, brandHint, referencePrice) {
  const checkedAt = new Date().toISOString();
  let lastFail = null;
  for (const q of queries.slice(0, 2)) {
    const url = `https://www.ajio.com/api/search?fields=SITE&currentPage=0&pageSize=12&format=json&query=${encodeURIComponent(`${q}:relevance`)}&text=${encodeURIComponent(q)}&platform=Desktop`;
    const res = await fetchWithRetry(url, {
      timeoutMs: 5000,
      retries: 1,
      expectJson: true,
      headers: { Referer: 'https://www.ajio.com/' },
    });
    if (!res.ok) {
      lastFail = res;
      if (res.status === 'blocked' || res.status === 'rate_limited') break;
      continue;
    }
    const items = Array.isArray(res.json?.products) ? res.json.products : [];
    const cards = items.map((item) => {
      const brandName = String(item?.fnlColorVariantData?.brandName || '').trim();
      const rawName = String(item?.name || '').trim();
      const title = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase().split(' ')[0])
        ? `${brandName} ${rawName}`
        : rawName;
      const relUrl = String(item?.url || '').trim();
      return {
        storeId: 'ajio',
        storeName: 'Ajio',
        title,
        url: relUrl ? (relUrl.startsWith('http') ? relUrl : `https://www.ajio.com${relUrl}`) : '',
        price: parseSellingINR(item?.price?.value),
        imageUrl: normalizeImageUrl(item?.images?.[0]?.url || item?.fnlColorVariantData?.outfitPictureURL || ''),
        inStock: item?.stock?.stockLevelStatus !== 'outOfStock',
      };
    });
    const { verified, unavailable } = selectBestCandidate(cards, targetTitle, brandHint, referencePrice, false);
    if (verified.length > 0) {
      return { storeId: 'ajio', storeName: 'Ajio', status: 'verified', offers: verified, unavailableOffers: unavailable, reason: 'Verified live from Ajio', checkedAt };
    }
    if (unavailable.length > 0) {
      return { storeId: 'ajio', storeName: 'Ajio', status: unavailable[0].inStock === false ? 'out_of_stock' : 'price_unavailable', offers: [], unavailableOffers: unavailable, reason: unavailable[0].reason, checkedAt };
    }
  }
  if (lastFail) {
    return { storeId: 'ajio', storeName: 'Ajio', status: lastFail.status, offers: [], unavailableOffers: [], reason: lastFail.reason, checkedAt };
  }
  return { storeId: 'ajio', storeName: 'Ajio', status: 'not_found', offers: [], unavailableOffers: [], reason: 'No exact match found', checkedAt };
}

async function fetchTiraOffer(queries, targetTitle, brandHint, referencePrice) {
  const checkedAt = new Date().toISOString();
  let lastFail = null;
  for (const q of queries.slice(0, 2)) {
    const url = `https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q=${encodeURIComponent(q)}&page_size=12`;
    const res = await fetchWithRetry(url, {
      timeoutMs: 5000,
      retries: 1,
      expectJson: true,
      headers: { Referer: 'https://www.tirabeauty.com/' },
    });
    if (!res.ok) {
      lastFail = res;
      if (res.status === 'blocked' || res.status === 'rate_limited') break;
      continue;
    }
    const items = Array.isArray(res.json?.items) ? res.json.items : [];
    const cards = items.map((item) => {
      const brandName = String(item?.brand?.name || '').trim();
      const rawName = String(item?.name || '').trim();
      const title = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase().split(' ')[0])
        ? `${brandName} ${rawName}`
        : rawName;
      const slug = String(item?.slug || '').trim();
      return {
        storeId: 'tirabeauty',
        storeName: 'Tira Beauty',
        title,
        url: slug ? `https://www.tirabeauty.com/product/${slug}` : '',
        price: parseSellingINR(item?.price?.effective?.min || item?.price?.effective?.max),
        imageUrl: normalizeImageUrl(item?.medias?.[0]?.url || ''),
        inStock: item?.sellable !== false,
      };
    });
    const { verified, unavailable } = selectBestCandidate(cards, targetTitle, brandHint, referencePrice, false);
    if (verified.length > 0) {
      return { storeId: 'tirabeauty', storeName: 'Tira Beauty', status: 'verified', offers: verified, unavailableOffers: unavailable, reason: 'Verified live from Tira Beauty', checkedAt };
    }
    if (unavailable.length > 0) {
      return { storeId: 'tirabeauty', storeName: 'Tira Beauty', status: unavailable[0].inStock === false ? 'out_of_stock' : 'price_unavailable', offers: [], unavailableOffers: unavailable, reason: unavailable[0].reason, checkedAt };
    }
  }
  if (lastFail) {
    return { storeId: 'tirabeauty', storeName: 'Tira Beauty', status: lastFail.status, offers: [], unavailableOffers: [], reason: lastFail.reason, checkedAt };
  }
  return { storeId: 'tirabeauty', storeName: 'Tira Beauty', status: 'not_found', offers: [], unavailableOffers: [], reason: 'No exact match found', checkedAt };
}

async function fetchNykaaOffer(queries, targetTitle, brandHint, referencePrice) {
  const checkedAt = new Date().toISOString();
  let lastFail = null;
  for (const q of queries.slice(0, 2)) {
    const url = `https://www.nykaa.com/app-api/index.php/search/products?search_str=${encodeURIComponent(q)}&page_no=1&sort=popularity&app_version=1.0&api_type=desktop`;
    const res = await fetchWithRetry(url, {
      timeoutMs: 5000,
      retries: 1,
      expectJson: true,
      headers: { Referer: 'https://www.nykaa.com/' },
    });
    if (!res.ok) {
      lastFail = res;
      if (res.status === 'blocked' || res.status === 'rate_limited') break;
      continue;
    }
    const items = Array.isArray(res.json?.response?.products)
      ? res.json.response.products
      : Array.isArray(res.json?.products)
        ? res.json.products
        : [];
    const cards = items.map((item) => {
      const title = String(item?.name || item?.title || '').trim();
      const slug = String(item?.slug || '').trim();
      const prodUrl = String(item?.product_url || '').trim();
      const id = String(item?.id || item?.productId || '').trim();
      const finalUrl = prodUrl
        ? prodUrl.startsWith('http') ? prodUrl : `https://www.nykaa.com/${prodUrl.replace(/^\/+/, '')}`
        : slug && id
          ? `https://www.nykaa.com/${slug}/p/${id}`
          : '';
      return {
        storeId: 'nykaa',
        storeName: 'Nykaa',
        title,
        url: finalUrl,
        price: parseSellingINR(item?.final_price || item?.offer_price),
        imageUrl: normalizeImageUrl(item?.image_url || item?.imageUrl || ''),
        inStock: item?.in_stock !== false && item?.is_out_of_stock !== true,
      };
    });
    const { verified, unavailable } = selectBestCandidate(cards, targetTitle, brandHint, referencePrice, false);
    if (verified.length > 0) {
      return { storeId: 'nykaa', storeName: 'Nykaa', status: 'verified', offers: verified, unavailableOffers: unavailable, reason: 'Verified live from Nykaa', checkedAt };
    }
    if (unavailable.length > 0) {
      return { storeId: 'nykaa', storeName: 'Nykaa', status: unavailable[0].inStock === false ? 'out_of_stock' : 'price_unavailable', offers: [], unavailableOffers: unavailable, reason: unavailable[0].reason, checkedAt };
    }
  }
  if (lastFail) {
    return { storeId: 'nykaa', storeName: 'Nykaa', status: lastFail.status, offers: [], unavailableOffers: [], reason: lastFail.reason, checkedAt };
  }
  return { storeId: 'nykaa', storeName: 'Nykaa', status: 'not_found', offers: [], unavailableOffers: [], reason: 'No exact match found', checkedAt };
}

async function fetchTataCliqOffer(queries, targetTitle, brandHint, referencePrice) {
  const checkedAt = new Date().toISOString();
  let lastFail = null;
  for (const q of queries.slice(0, 2)) {
    const url = `https://searchbff.tatacliq.com/products/mpl/search?searchText=${encodeURIComponent(`${q}:relevance:inStockFlag:true`)}&isKeywordRedirect=false&isKeywordRedirectEnabled=true&channel=WEB&isMDE=true&isTextSearch=true&isFilter=false&qc=false&page=0&pageSize=12&typeID=all`;
    const res = await fetchWithRetry(url, { timeoutMs: 5000, retries: 1, expectJson: true });
    if (!res.ok) {
      lastFail = res;
      if (res.status === 'blocked' || res.status === 'rate_limited') break;
      continue;
    }
    const items = Array.isArray(res.json?.searchresult) ? res.json.searchresult : [];
    const cards = items.map((item) => {
      const webPath = String(item?.webURL || '').trim();
      return {
        storeId: 'tatacliq',
        storeName: 'Tata CLiQ',
        title: String(item?.productname || '').trim(),
        url: webPath ? (webPath.startsWith('http') ? webPath : `https://www.tatacliq.com${webPath}`) : '',
        price: parseSellingINR(item?.price?.sellingPrice?.doubleValue),
        imageUrl: normalizeImageUrl(item?.imageURL || item?.galleryImagesList?.[0] || ''),
        inStock: item?.inStockFlag !== false,
      };
    });
    const { verified, unavailable } = selectBestCandidate(cards, targetTitle, brandHint, referencePrice, false);
    if (verified.length > 0) {
      return { storeId: 'tatacliq', storeName: 'Tata CLiQ', status: 'verified', offers: verified, unavailableOffers: unavailable, reason: 'Verified live from Tata CLiQ', checkedAt };
    }
    if (unavailable.length > 0) {
      return { storeId: 'tatacliq', storeName: 'Tata CLiQ', status: unavailable[0].inStock === false ? 'out_of_stock' : 'price_unavailable', offers: [], unavailableOffers: unavailable, reason: unavailable[0].reason, checkedAt };
    }
  }
  if (lastFail) {
    return { storeId: 'tatacliq', storeName: 'Tata CLiQ', status: lastFail.status, offers: [], unavailableOffers: [], reason: lastFail.reason, checkedAt };
  }
  return { storeId: 'tatacliq', storeName: 'Tata CLiQ', status: 'not_found', offers: [], unavailableOffers: [], reason: 'No exact match found', checkedAt };
}

async function fetchCromaOffer(queries, targetTitle, brandHint, referencePrice) {
  const checkedAt = new Date().toISOString();
  let lastFail = null;
  for (const q of queries.slice(0, 2)) {
    const url = `https://api.croma.com/searchservices/v1/search?currentPage=0&query=${encodeURIComponent(`${q}:relevance`)}&fields=FULL&channel=WEB&channelCode=400049`;
    const res = await fetchWithRetry(url, {
      timeoutMs: 5000,
      retries: 1,
      expectJson: true,
      headers: { Origin: 'https://www.croma.com', Referer: 'https://www.croma.com/' },
    });
    if (!res.ok) {
      lastFail = res;
      if (res.status === 'blocked' || res.status === 'rate_limited') break;
      continue;
    }
    const items = Array.isArray(res.json?.products) ? res.json.products : [];
    const cards = items.map((item) => {
      const relUrl = String(item?.url || '').trim();
      return {
        storeId: 'croma',
        storeName: 'Croma',
        title: String(item?.name || '').trim(),
        url: relUrl ? (relUrl.startsWith('http') ? relUrl : `https://www.croma.com${relUrl}`) : '',
        price: parseSellingINR(item?.price?.value),
        imageUrl: normalizeImageUrl(item?.plpImage || ''),
        inStock: item?.stock?.stockLevelStatus !== 'outOfStock',
      };
    });
    const { verified, unavailable } = selectBestCandidate(cards, targetTitle, brandHint, referencePrice, false);
    if (verified.length > 0) {
      return { storeId: 'croma', storeName: 'Croma', status: 'verified', offers: verified, unavailableOffers: unavailable, reason: 'Verified live from Croma', checkedAt };
    }
    if (unavailable.length > 0) {
      return { storeId: 'croma', storeName: 'Croma', status: unavailable[0].inStock === false ? 'out_of_stock' : 'price_unavailable', offers: [], unavailableOffers: unavailable, reason: unavailable[0].reason, checkedAt };
    }
  }
  if (lastFail) {
    return { storeId: 'croma', storeName: 'Croma', status: lastFail.status, offers: [], unavailableOffers: [], reason: lastFail.reason, checkedAt };
  }
  return { storeId: 'croma', storeName: 'Croma', status: 'not_found', offers: [], unavailableOffers: [], reason: 'No exact match found', checkedAt };
}

async function fetchRelianceDigitalOffer(queries, targetTitle, brandHint, referencePrice) {
  const checkedAt = new Date().toISOString();
  let lastFail = null;
  for (const q of queries.slice(0, 2)) {
    const url = `https://www.reliancedigital.in/ext/raven-api/catalog/v1.0/products?q=${encodeURIComponent(q)}&page_size=12`;
    const res = await fetchWithRetry(url, {
      timeoutMs: 5000,
      retries: 1,
      expectJson: true,
      headers: { Referer: 'https://www.reliancedigital.in/' },
    });
    if (!res.ok) {
      lastFail = res;
      if (res.status === 'blocked' || res.status === 'rate_limited') break;
      continue;
    }
    const items = Array.isArray(res.json?.items) ? res.json.items : [];
    const cards = items.map((item) => {
      const brandName = String(item?.brand?.name || '').trim();
      const rawName = String(item?.name || '').trim();
      const title = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase().split(' ')[0])
        ? `${brandName} ${rawName}`
        : rawName;
      const slug = String(item?.slug || '').trim();
      return {
        storeId: 'reliancedigital',
        storeName: 'Reliance Digital',
        title,
        url: slug ? `https://www.reliancedigital.in/product/${slug}` : '',
        price: parseSellingINR(item?.price?.effective?.min || item?.price?.effective?.max),
        imageUrl: normalizeImageUrl(item?.medias?.[0]?.url || ''),
        inStock: item?.sellable !== false,
      };
    });
    const { verified, unavailable } = selectBestCandidate(cards, targetTitle, brandHint, referencePrice, false);
    if (verified.length > 0) {
      return { storeId: 'reliancedigital', storeName: 'Reliance Digital', status: 'verified', offers: verified, unavailableOffers: unavailable, reason: 'Verified live from Reliance Digital', checkedAt };
    }
    if (unavailable.length > 0) {
      return { storeId: 'reliancedigital', storeName: 'Reliance Digital', status: unavailable[0].inStock === false ? 'out_of_stock' : 'price_unavailable', offers: [], unavailableOffers: unavailable, reason: unavailable[0].reason, checkedAt };
    }
  }
  if (lastFail) {
    return { storeId: 'reliancedigital', storeName: 'Reliance Digital', status: lastFail.status, offers: [], unavailableOffers: [], reason: lastFail.reason, checkedAt };
  }
  return { storeId: 'reliancedigital', storeName: 'Reliance Digital', status: 'not_found', offers: [], unavailableOffers: [], reason: 'No exact match found', checkedAt };
}

const ADAPTER_BY_STORE = {
  amazon: fetchAmazonOffer,
  flipkart: fetchFlipkartOffer,
  myntra: fetchMyntraOffer,
  ajio: fetchAjioOffer,
  nykaa: fetchNykaaOffer,
  tirabeauty: fetchTiraOffer,
  tatacliq: fetchTataCliqOffer,
  croma: fetchCromaOffer,
  reliancedigital: fetchRelianceDigitalOffer,
};

/**
 * Search ALL relevant supported retailers independently in parallel using multiple normalized queries.
 * Returns { offers, unavailableOffers, retailerStatuses }.
 */
export async function searchAllRetailersInParallel({
  identity,
  targetTitle = '',
  brandHint = '',
  referencePrice = 0,
  skipStoreIds = [],
  visualOnlyMode = false,
}) {
  const effectiveIdentity = identity || extractCanonicalProductIdentity(targetTitle, brandHint);
  const effectiveTitle = targetTitle || effectiveIdentity.originalTitle || effectiveIdentity.cleanedTitle;
  const effectiveBrand = brandHint || effectiveIdentity.brand || '';

  // For generic titles without specific model tokens (e.g. "INOVERA Women Evening Clutch"),
  // never run text-only cross-store matching; caller must pass visualOnlyMode + CLIP check.
  if (!visualOnlyMode && !hasSpecificModelToken(effectiveTitle, effectiveBrand)) {
    return {
      offers: [],
      unavailableOffers: [],
      retailerStatuses: [],
    };
  }

  const queries =
    Array.isArray(effectiveIdentity.searchQueries) && effectiveIdentity.searchQueries.length > 0
      ? effectiveIdentity.searchQueries
      : [effectiveIdentity.cleanedTitle || effectiveTitle];

  const skipSet = new Set((skipStoreIds || []).map((s) => String(s || '').toLowerCase()));
  const storeIds = visualOnlyMode
    ? ['flipkart', 'amazon'].filter((id) => !skipSet.has(id))
    : getTargetRetailersForCategory(effectiveIdentity.category).filter((id) => !skipSet.has(id));

  const settled = await Promise.all(
    storeIds.map(async (storeId) => {
      const adapter = ADAPTER_BY_STORE[storeId];
      if (!adapter) {
        return {
          storeId,
          storeName: canonicalStoreNameFromId(storeId),
          status: 'not_found',
          offers: [],
          unavailableOffers: [],
          reason: 'Unsupported store',
          checkedAt: new Date().toISOString(),
        };
      }
      if (isStoreInCooldown(storeId)) {
        return {
          storeId,
          storeName: canonicalStoreNameFromId(storeId),
          status: 'rate_limited',
          offers: [],
          unavailableOffers: [],
          reason: 'Temporarily in cooldown after anti-bot/rate-limit response',
          checkedAt: new Date().toISOString(),
        };
      }
      try {
        const res = await adapter(queries, effectiveTitle, effectiveBrand, referencePrice, visualOnlyMode);
        if (res.status === 'blocked' || res.status === 'rate_limited') {
          recordStoreCooldown(storeId, res.status);
        }
        return res;
      } catch (err) {
        return {
          storeId,
          storeName: canonicalStoreNameFromId(storeId),
          status: 'error',
          offers: [],
          unavailableOffers: [],
          reason: err?.message || 'Adapter error',
          checkedAt: new Date().toISOString(),
        };
      }
    })
  );

  const offers = [];
  const unavailableOffers = [];
  const retailerStatuses = [];

  for (const res of settled) {
    retailerStatuses.push({
      storeId: res.storeId,
      storeName: res.storeName,
      status: res.status,
      reason: res.reason,
      checkedAt: res.checkedAt,
    });
    for (const o of res.offers || []) {
      offers.push({
        storeId: o.storeId,
        storeName: o.storeName,
        matchedTitle: o.title,
        productTitle: o.title,
        price: o.price,
        priceINR: o.price,
        url: o.url,
        imageUrl: o.imageUrl || '',
        inStock: true,
        priceVerified: true,
        verificationMethod: 'retailer_adapter',
        matchScore: o.matchScore,
        score: o.matchScore,
        checkedAt: res.checkedAt,
        source: 'live_adapter',
      });
    }
    for (const u of res.unavailableOffers || []) {
      unavailableOffers.push({
        storeId: u.storeId,
        storeName: u.storeName,
        matchedTitle: u.title,
        url: u.url,
        inStock: u.inStock,
        reason: u.reason,
        checkedAt: res.checkedAt,
      });
    }
  }

  return { offers, unavailableOffers, retailerStatuses };
}
