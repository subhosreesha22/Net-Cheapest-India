import { safeExternalFetch, hostnameMatchesAllowedDomains } from './networkGuard.js';
import { normalizeStoreId, canonicalStoreNameFromId } from '../engine/canonicalProduct.js';

export const STORE_DOMAIN_ALLOWLIST = {
  amazon: ['amazon.in'],
  flipkart: ['flipkart.com'],
  myntra: ['myntra.com'],
  ajio: ['ajio.com'],
  tatacliq: ['tatacliq.com'],
  croma: ['croma.com'],
  reliancedigital: ['reliancedigital.in'],
  nykaa: ['nykaa.com'],
  tirabeauty: ['tirabeauty.com'],
  nykaafashion: ['nykaafashion.com'],
  vijaysales: ['vijaysales.com'],
  jiomart: ['jiomart.com'],
  meesho: ['meesho.com'],
  zepto: ['zepto.com', 'zeptonow.com'],
  blinkit: ['blinkit.com'],
  bigbasket: ['bigbasket.com'],
  snapdeal: ['snapdeal.com'],
};

const ALL_ALLOWED_RETAILER_DOMAINS = Object.values(STORE_DOMAIN_ALLOWLIST).flat();

const NON_PRODUCT_PATH_RE =
  /\/(search|s\/?$|s\?|catalogsearch|searchb|cart|checkout|bag|wishlist|login|signin|account|orders|help|support|offers|deals|category|categories|collections\/?$|brand\/?$|store\/?$)/i;

const PRODUCT_URL_PATTERNS = {
  amazon: /\/(?:dp|gp\/product)\/[A-Z0-9]{10}\b/i,
  flipkart: /\/p\/itm[a-z0-9]+|[?&]pid=[a-z0-9]+/i,
  myntra: /\/\d{5,}\/buy(?:\/|$|\?)/i,
  ajio: /\/p\/[a-z0-9_-]{4,}/i,
  tatacliq: /\/p-mp\d+/i,
  croma: /\/p\/\d{4,}/i,
  reliancedigital: /\/(?:p|product)\/[^/?#]{3,}/i,
  nykaa: /\/p\/\d{4,}/i,
  tirabeauty: /\/product\/[^/?#]{3,}/i,
  nykaafashion: /\/p\/\d{4,}/i,
  vijaysales: /\/p\/[^/?#]{3,}|\/\d{5,}/i,
  jiomart: /\/p\/[^/?#]{3,}/i,
  meesho: /\/p\/[a-z0-9]{4,}/i,
  zepto: /\/(?:pn|pvid)\/[^/?#]{3,}/i,
  blinkit: /\/(?:prn|prid)\/[^/?#]{3,}/i,
  bigbasket: /\/pd\/\d+/i,
  snapdeal: /\/product\/[^/?#]{3,}\/\d+/i,
};

export function inferStoreIdFromUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = parsed.hostname.toLowerCase();
    for (const [storeId, domains] of Object.entries(STORE_DOMAIN_ALLOWLIST)) {
      if (hostnameMatchesAllowedDomains(host, domains)) return storeId;
    }
    return '';
  } catch {
    return '';
  }
}

export function isValidRetailerProductUrl(rawUrl, expectedStoreId = '') {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { valid: false, reason: 'Invalid product URL' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Product URL must use HTTPS' };
  }

  const inferredStoreId = inferStoreIdFromUrl(parsed.toString());
  if (!inferredStoreId) {
    return { valid: false, reason: `Domain ${parsed.hostname} is not a supported Indian retailer` };
  }

  const normExpected = normalizeStoreId(expectedStoreId);
  if (normExpected && STORE_DOMAIN_ALLOWLIST[normExpected] && inferredStoreId !== normExpected) {
    return {
      valid: false,
      reason: `URL domain (${parsed.hostname}) does not match expected store (${canonicalStoreNameFromId(normExpected)})`,
    };
  }

  const pathAndQuery = `${parsed.pathname}${parsed.search}`;
  if (NON_PRODUCT_PATH_RE.test(parsed.pathname) || parsed.pathname === '/' || parsed.pathname.length < 4) {
    return { valid: false, reason: 'URL points to a search, cart, or non-product page instead of a direct product page' };
  }

  const storePattern = PRODUCT_URL_PATTERNS[inferredStoreId];
  if (storePattern && !storePattern.test(pathAndQuery)) {
    return {
      valid: false,
      reason: `URL does not match a direct ${canonicalStoreNameFromId(inferredStoreId)} product page`,
    };
  }

  return {
    valid: true,
    storeId: inferredStoreId,
    storeName: canonicalStoreNameFromId(inferredStoreId),
    url: parsed.toString(),
  };
}

function parsePlausibleInrPrice(raw) {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') {
    const n = Math.round(raw);
    return n >= 50 && n <= 2000000 ? n : 0;
  }
  const str = String(raw).replace(/\s+/g, ' ').trim();
  if (!str || /\/\s*mo|per\s*month|emi|cashback|save\s*₹|off\b/i.test(str)) return 0;
  const m = str.match(/([0-9]{1,3}(?:,[0-9]{2,3})+|\d+)(?:\.(\d{1,2}))?/);
  if (!m) return 0;
  const n = Math.round(parseFloat(m[1].replace(/,/g, '')));
  return Number.isFinite(n) && n >= 50 && n <= 2000000 ? n : 0;
}

function decodeHtmlText(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractJsonLdProductData(html) {
  const scriptRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(html)) !== null) {
    try {
      const rawJson = m[1].trim();
      if (!rawJson) continue;
      const parsed = JSON.parse(rawJson);
      const nodes = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.['@graph'])
          ? parsed['@graph']
          : [parsed];

      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const typeStr = Array.isArray(node['@type'])
          ? node['@type'].join(' ').toLowerCase()
          : String(node['@type'] || '').toLowerCase();
        if (!typeStr.includes('product')) continue;

        const offersRaw = node.offers;
        const offerList = Array.isArray(offersRaw)
          ? offersRaw
          : offersRaw && Array.isArray(offersRaw.offers)
            ? offersRaw.offers
            : offersRaw
              ? [offersRaw]
              : [];

        let price = 0;
        let inStock = true;
        for (const offer of offerList) {
          if (!offer || typeof offer !== 'object') continue;
          const avail = String(offer.availability || '').toLowerCase();
          if (avail.includes('outofstock') || avail.includes('soldout') || avail.includes('discontinued')) {
            inStock = false;
          }
          const candidatePrice = parsePlausibleInrPrice(offer.price ?? offer.lowPrice ?? offer.priceSpecification?.price);
          if (candidatePrice > 0) {
            price = candidatePrice;
            if (!avail || avail.includes('instock') || avail.includes('limitedavailability')) {
              inStock = true;
              break;
            }
          }
        }

        const title = decodeHtmlText(node.name || '');
        const imgRaw = Array.isArray(node.image) ? node.image[0] : node.image;
        const imageUrl = typeof imgRaw === 'string' ? imgRaw : (imgRaw?.url || '');

        if (price > 0 || !inStock) {
          return {
            found: true,
            title,
            price,
            inStock,
            imageUrl,
            verificationMethod: 'json_ld',
          };
        }
      }
    } catch {
      // Malformed JSON-LD block
    }
  }
  return { found: false };
}

export function extractMetaProductData(html) {
  const priceMeta =
    html.match(/<meta[^>]+property=["'](?:product:price:amount|og:price:amount)["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["'](?:product:price:amount|og:price:amount)["']/i) ||
    html.match(/itemprop=["']price["'][^>]+content=["']([^"']+)["']/i);
  const titleMeta =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const availMeta = html.match(/<meta[^>]+property=["'](?:product:availability|og:availability)["'][^>]+content=["']([^"']+)["']/i);

  const price = priceMeta ? parsePlausibleInrPrice(priceMeta[1]) : 0;
  const availStr = availMeta ? availMeta[1].toLowerCase() : '';
  const inStock = !(availStr.includes('out of stock') || availStr.includes('oos') || availStr.includes('sold out'));
  const title = titleMeta ? decodeHtmlText(titleMeta[1]) : '';

  if (price > 0) {
    return { found: true, title, price, inStock, verificationMethod: 'product_meta' };
  }
  return { found: false, title, inStock };
}

export function extractStoreDomSellingPrice(html, storeId) {
  const outOfStockRe =
    /\b(currently\s+unavailable|out\s+of\s+stock|sold\s+out|notify\s+me\s+when\s+available|temporarily\s+out\s+of\s+stock)\b/i;

  const patternsByStore = {
    amazon: [
      /"priceToPay"[\s\S]{0,220}?"priceAmount"\s*:\s*([0-9.]+)/i,
      /class=["'][^"']*priceToPay[^"']*["'][\s\S]{0,240}?class=["']a-price-whole["'][^>]*>([0-9,]+)/i,
      /id=["']corePriceDisplay_desktop_feature_div["'][\s\S]{0,600}?class=["']a-offscreen["'][^>]*>\s*₹?\s*([0-9,]+(?:\.\d{1,2})?)/i,
    ],
    flipkart: [
      /"sellingPrice"\s*:\s*\{[^}]*"value"\s*:\s*(\d+)/i,
      /"finalPrice"\s*:\s*\{[^}]*"value"\s*:\s*(\d+)/i,
      /class=["'][^"']*(?:Nx9bqj|hZ3P6w|_30jeq3)[^"']*["'][^>]*>\s*₹\s*([0-9,]+)/i,
    ],
    myntra: [
      /"discountedPrice"\s*:\s*(\d+)/i,
      /"price"\s*:\s*\{[^}]*"discounted"\s*:\s*(\d+)/i,
    ],
    ajio: [
      /"price"\s*:\s*\{[^}]*"value"\s*:\s*([0-9.]+)/i,
      /"offerPrice"\s*:\s*\{[^}]*"value"\s*:\s*([0-9.]+)/i,
    ],
    tatacliq: [
      /"sellingPrice"\s*:\s*\{[^}]*"doubleValue"\s*:\s*([0-9.]+)/i,
      /"winningSellerPrice"\s*:\s*\{[^}]*"doubleValue"\s*:\s*([0-9.]+)/i,
    ],
    croma: [
      /"price"\s*:\s*\{[^}]*"value"\s*:\s*([0-9.]+)/i,
      /id=["']pdp-product-price["'][^>]*>\s*₹?\s*([0-9,]+)/i,
    ],
    reliancedigital: [
      /"offerPrice"\s*:\s*([0-9.]+)/i,
      /"sellingPrice"\s*:\s*([0-9.]+)/i,
    ],
    nykaa: [
      /"final_price"\s*:\s*([0-9.]+)/i,
      /"offerPrice"\s*:\s*([0-9.]+)/i,
    ],
    tirabeauty: [
      /"effective"\s*:\s*\{[^}]*"min"\s*:\s*([0-9.]+)/i,
    ],
  };

  const patterns = patternsByStore[storeId] || [];
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) {
      const price = parsePlausibleInrPrice(m[1]);
      if (price > 0) {
        return {
          found: true,
          price,
          inStock: !outOfStockRe.test(html.slice(0, 120000)),
          verificationMethod: `store_dom_${storeId}`,
        };
      }
    }
  }

  return {
    found: false,
    price: 0,
    inStock: !outOfStockRe.test(html.slice(0, 120000)),
  };
}

export async function verifyRetailerOfferOnServer({ url, expectedStoreId = '', timeoutMs = 6500 }) {
  const checkedAt = new Date().toISOString();
  const urlCheck = isValidRetailerProductUrl(url, expectedStoreId);
  if (!urlCheck.valid) {
    return {
      verified: false,
      inStock: false,
      price: 0,
      storeId: normalizeStoreId(expectedStoreId),
      storeName: canonicalStoreNameFromId(expectedStoreId),
      url: String(url || ''),
      reason: urlCheck.reason,
      checkedAt,
    };
  }

  const allowedDomains = STORE_DOMAIN_ALLOWLIST[urlCheck.storeId] || ALL_ALLOWED_RETAILER_DOMAINS;

  try {
    const { response, finalUrl } = await safeExternalFetch(urlCheck.url, {
      allowedDomains,
      maxRedirects: 3,
      timeoutMs,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
    });

    if (!response.ok) {
      return {
        verified: false,
        inStock: true,
        price: 0,
        storeId: urlCheck.storeId,
        storeName: urlCheck.storeName,
        url: finalUrl,
        reason: `Retailer returned HTTP ${response.status}; could not independently verify selling price`,
        checkedAt,
      };
    }

    const html = await response.text();
    if (!html || html.length < 400) {
      return {
        verified: false,
        inStock: true,
        price: 0,
        storeId: urlCheck.storeId,
        storeName: urlCheck.storeName,
        url: finalUrl,
        reason: 'Empty or challenge page returned by retailer',
        checkedAt,
      };
    }

    if (/captcha|robot check|enter the characters you see below|access denied/i.test(html.slice(0, 20000))) {
      return {
        verified: false,
        inStock: true,
        price: 0,
        storeId: urlCheck.storeId,
        storeName: urlCheck.storeName,
        url: finalUrl,
        reason: 'Retailer anti-bot challenge prevented independent price verification',
        checkedAt,
      };
    }

    const jsonLd = extractJsonLdProductData(html);
    if (jsonLd.found) {
      if (!jsonLd.inStock) {
        return {
          verified: false,
          inStock: false,
          price: 0,
          matchedTitle: jsonLd.title || '',
          storeId: urlCheck.storeId,
          storeName: urlCheck.storeName,
          url: finalUrl,
          reason: 'Out of stock',
          checkedAt,
        };
      }
      if (jsonLd.price > 0) {
        return {
          verified: true,
          inStock: true,
          price: jsonLd.price,
          matchedTitle: jsonLd.title || '',
          imageUrl: jsonLd.imageUrl || '',
          storeId: urlCheck.storeId,
          storeName: urlCheck.storeName,
          url: finalUrl,
          verificationMethod: jsonLd.verificationMethod,
          checkedAt,
        };
      }
    }

    const meta = extractMetaProductData(html);
    if (meta.found && meta.price > 0) {
      if (!meta.inStock) {
        return {
          verified: false,
          inStock: false,
          price: 0,
          matchedTitle: meta.title || '',
          storeId: urlCheck.storeId,
          storeName: urlCheck.storeName,
          url: finalUrl,
          reason: 'Out of stock',
          checkedAt,
        };
      }
      return {
        verified: true,
        inStock: true,
        price: meta.price,
        matchedTitle: meta.title || '',
        storeId: urlCheck.storeId,
        storeName: urlCheck.storeName,
        url: finalUrl,
        verificationMethod: meta.verificationMethod,
        checkedAt,
      };
    }

    const dom = extractStoreDomSellingPrice(html, urlCheck.storeId);
    if (!dom.inStock) {
      return {
        verified: false,
        inStock: false,
        price: 0,
        matchedTitle: meta.title || '',
        storeId: urlCheck.storeId,
        storeName: urlCheck.storeName,
        url: finalUrl,
        reason: 'Out of stock',
        checkedAt,
      };
    }
    if (dom.found && dom.price > 0) {
      return {
        verified: true,
        inStock: true,
        price: dom.price,
        matchedTitle: meta.title || '',
        storeId: urlCheck.storeId,
        storeName: urlCheck.storeName,
        url: finalUrl,
        verificationMethod: dom.verificationMethod,
        checkedAt,
      };
    }

    return {
      verified: false,
      inStock: true,
      price: 0,
      matchedTitle: meta.title || '',
      storeId: urlCheck.storeId,
      storeName: urlCheck.storeName,
      url: finalUrl,
      reason: 'Could not extract verified selling price from retailer page',
      checkedAt,
    };
  } catch (err) {
    return {
      verified: false,
      inStock: true,
      price: 0,
      storeId: urlCheck.storeId,
      storeName: urlCheck.storeName,
      url: urlCheck.url,
      reason: err instanceof Error ? err.message : 'Backend verification request failed',
      checkedAt,
    };
  }
}
