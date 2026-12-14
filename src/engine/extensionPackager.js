import JSZip from 'jszip';

const MANIFEST_JSON = `{
  "manifest_version": 3,
  "name": "NetCheapest India - Price Finder & Tracker",
  "short_name": "NetCheapest",
  "version": "2.8.0",
  "description": "Live INR price & picture comparison across Indian shopping websites.",
  "icons": {
    "16": "assets/icon16.png",
    "48": "assets/icon48.png",
    "128": "assets/icon128.png"
  },
  "action": {
    "default_popup": "popup/popup.html",
    "default_icon": {
      "16": "assets/icon16.png",
      "48": "assets/icon48.png",
      "128": "assets/icon128.png"
    },
    "default_title": "NetCheapest India Price Comparison"
  },
  "permissions": [
    "activeTab",
    "tabs",
    "storage",
    "scripting",
    "alarms"
  ],
  "host_permissions": [
    "https://*/*",
    "http://localhost:3000/*"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "content_scripts": [
    {
      "matches": [
        "https://*/*"
      ],
      "exclude_matches": [
        "https://*.google.com/*",
        "https://*.google.co.in/*",
        "https://*.youtube.com/*",
        "https://*.gmail.com/*",
        "https://*.github.com/*",
        "https://*.wikipedia.org/*",
        "https://*.linkedin.com/*",
        "https://*.twitter.com/*",
        "https://*.x.com/*",
        "https://*.reddit.com/*",
        "https://*.whatsapp.com/*",
        "https://*.instagram.com/*",
        "https://*.facebook.com/*",
        "https://*.chatgpt.com/*",
        "https://*.openai.com/*",
        "__NETCHEAPEST_APP_ORIGIN__/*"
      ],
      "js": [
        "utils/detector.js",
        "utils/comparisonEngine.js",
        "content.js"
      ],
      "css": [
        "content.css"
      ],
      "run_at": "document_idle"
    }
  ],
  "web_accessible_resources": [
    {
      "resources": [
        "assets/*"
      ],
      "matches": [
        "<all_urls>"
      ]
    }
  ]
}
`;

const DETECTOR_JS = `/**
 * NetCheapest India - Exact Product & Selling Price Detector (INR Edition)
 * FIXED v1.4.0:
 *  - Prevents misreading crossed-out MRP, EMI ("₹500/month"), cashback, or wrong-product prices on Flipkart & Amazon
 *  - Rejects category/search/filter pages so we only analyze an opened product detail page
 *  - Adds smart visible selling-price DOM scan near <h1> when Flipkart rotates CSS class names
 *  - Includes JSON-LD and OpenGraph fallbacks + detailed console.log output
 */
(function (root) {
  const SITES = [
    {
      id: 'flipkart',
      name: 'Flipkart',
      match: /flipkart\\.com/i,
      isProductUrl: (url) => /\\/p\\/itm/i.test(url) || /[?&]pid=/i.test(url),
      titleSelectors: ['span.VU-ZEz', 'h1.yhB1nd', 'h1._6EBuvT', 'h1 span', 'h1'],
      priceSelectors: [
        'div.Nx9bqj.CxhGGd',
        'div.hZ3P6w.bnqy13',
        'div._30jeq3._16Jk6d',
        'div.Nx9bqj',
        'div._30jeq3'
      ],
      imageSelectors: ['img.DByuf4', 'img._396cs4', 'img._2r_T1I', 'img[src*="rukminim"]']
    },
    {
      id: 'amazon',
      name: 'Amazon.in',
      match: /amazon\\.in/i,
      isProductUrl: (url) => /\\/(dp|gp\\/product)\\/[A-Z0-9]{10}/i.test(url),
      titleSelectors: ['#productTitle', 'h1#title span', 'h1#title', 'h1'],
      priceSelectors: [
        '#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen',
        '#corePriceDisplay_desktop_feature_div .a-price-whole',
        '#corePrice_feature_div .priceToPay .a-offscreen',
        '#corePrice_feature_div .a-price .a-offscreen',
        '.apexPriceToPay .a-offscreen',
        '#priceblock_ourprice',
        '#priceblock_dealprice'
      ],
      imageSelectors: ['#landingImage', '#imgBlkFront', '#main-image-container img']
    },
    {
      id: 'myntra',
      name: 'Myntra',
      match: /myntra\\.com/i,
      isProductUrl: (url) => /\\/[0-9]+\\/buy/i.test(url),
      titleSelectors: ['.pdp-name', '.pdp-title', 'h1.pdp-name', 'h1'],
      priceSelectors: ['.pdp-price strong', '.pdp-price', 'span.pdp-price', '.pdp-mrp strong'],
      imageSelectors: ['.image-grid-image', 'img']
    },
    {
      id: 'ajio',
      name: 'Ajio',
      match: /ajio\\.com/i,
      isProductUrl: (url) => /\\/p\\//i.test(url),
      titleSelectors: ['.prod-name', 'h1.prod-name', 'h1'],
      priceSelectors: ['.prod-sp', '.prod-price-section .prod-sp'],
      imageSelectors: ['.rilrtl-lazy-img', 'img']
    },
    {
      id: 'tatacliq',
      name: 'Tata CLiQ',
      match: /tatacliq\\.com/i,
      isProductUrl: (url) => /\\/p-mp/i.test(url),
      titleSelectors: ['h1.ProductDetailsMainCard__productName', '[class*="productName"]', 'h1'],
      priceSelectors: ['.ProductDetailsMainCard__price', '[class*="Price"]', '[class*="price"]'],
      imageSelectors: ['img']
    },
    {
      id: 'croma',
      name: 'Croma',
      match: /croma\\.com/i,
      isProductUrl: (url) => /\\/p\\/[0-9]+/i.test(url),
      titleSelectors: ['h1.pd-title', 'h1.pd-title-normal', 'h1'],
      priceSelectors: ['#pdp-product-price', '.pdpPriceMrp .amount', '.amount'],
      imageSelectors: ['[id="0prod_img"]', '.pdp-img img', 'img']
    },
    {
      id: 'reliancedigital',
      name: 'Reliance Digital',
      match: /reliancedigital\\.in/i,
      isProductUrl: (url) => /\\/p\\/|\\/product\\//i.test(url),
      titleSelectors: ['h1.pdp__title', 'h1'],
      priceSelectors: ['.pdp__offerPrice', '[class*="offerPrice"]'],
      imageSelectors: ['#myimage', 'img']
    },
    {
      id: 'nykaa',
      name: 'Nykaa',
      match: /nykaa\\.com/i,
      isProductUrl: (url) => /\\/p\\/[0-9]+/i.test(url),
      titleSelectors: ['h1.css-1gc4x7i', 'h1'],
      priceSelectors: ['.css-1jczs19', '[class*="price"]'],
      imageSelectors: ['img']
    },
    {
      id: 'vijaysales',
      name: 'Vijay Sales',
      match: /vijaysales\\.com/i,
      isProductUrl: (url) => /\\/p\\/|vijay/i.test(url),
      titleSelectors: ['h1#ContentPlaceHolder1_h1ProductTitle', 'h1'],
      priceSelectors: ['#ContentPlaceHolder1_lblVSP', '.price'],
      imageSelectors: ['img']
    },
    {
      id: 'zepto',
      name: 'Zepto',
      match: /zepto(now)?\\.com/i,
      isProductUrl: (url) => /\\/pn\\//i.test(url) || /\\/pvid\\//i.test(url),
      titleSelectors: ['h1', '[data-testid="product-title"]', '[class*="product-name"]'],
      priceSelectors: ['[data-testid="product-price"]', '[class*="selling-price"]'],
      imageSelectors: ['img[src*="zepto"]', 'img[src*="cdn.zeptonow"]', 'img']
    },
    {
      id: 'blinkit',
      name: 'Blinkit',
      match: /blinkit\\.com/i,
      isProductUrl: (url) => /\\/prn\\//i.test(url) || /\\/prid\\//i.test(url),
      titleSelectors: ['h1', '[class*="ProductTitle"]'],
      priceSelectors: ['[data-testid="product-price"]', '[class*="SellingPrice"]'],
      imageSelectors: ['img[src*="grofers"]', 'img[src*="blinkit"]', 'img']
    },
    {
      id: 'nykaafashion',
      name: 'Nykaa Fashion',
      match: /nykaafashion\\.com/i,
      isProductUrl: (url) => /\\/p\\//i.test(url),
      titleSelectors: ['h1', '[data-at="product-name"]'],
      priceSelectors: ['[data-at="sp"]', '[class*="price"]'],
      imageSelectors: ['img']
    },
    {
      id: 'jiomart',
      name: 'JioMart',
      match: /jiomart\\.com/i,
      isProductUrl: (url) => /\\/p\\//i.test(url),
      titleSelectors: ['#pdp_product_name', 'h1'],
      priceSelectors: ['#price_section .jm-heading-xs', '.jm-heading-xs', '[class*="price"]'],
      imageSelectors: ['img']
    },
    {
      id: 'meesho',
      name: 'Meesho',
      match: /meesho\\.com/i,
      isProductUrl: (url) => /\\/p\\//i.test(url),
      titleSelectors: ['h1', 'span[color="greyT2"]'],
      priceSelectors: ['h4', '[class*="price"]'],
      imageSelectors: ['img']
    }
  ];

  function parseINRPrice(str) {
    if (!str) return 0;
    const cleaned = String(str).replace(/\\s+/g, ' ');
    // Reject EMI / monthly / discount-off text so we never read "₹500/month" as product price
    if (/\\/\\s*mo|per\\s*month|month|emi|cashback|save\\s*₹|off\\b/i.test(cleaned)) {
      return 0;
    }
    // FIXED: use '+' (at least one comma group) so unformatted prices like "₹ 12999"
    // fall through to \\d+ instead of truncating to the first 3 digits ("129")!
    const match = cleaned.match(/([0-9]{1,3}(?:,[0-9]{2,3})+|\\d+)(?:\\.([0-9]{1,2}))?/);
    if (!match) return 0;
    const whole = match[1].replace(/,/g, '');
    const parsed = parseFloat(whole);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function safeQuerySelector(sel) {
    try {
      return document.querySelector(sel);
    } catch (err) {
      return null;
    }
  }

  function isStrikeThrough(el) {
    if (!el || typeof window === 'undefined') return false;
    let node = el;
    for (let depth = 0; node && depth < 3; depth++) {
      if (node.tagName === 'DEL' || node.tagName === 'S') return true;
      try {
        const style = window.getComputedStyle(node);
        if (style && style.textDecorationLine && style.textDecorationLine.includes('line-through')) {
          return true;
        }
      } catch (e) {
        // Ignore
      }
      node = node.parentElement;
    }
    return false;
  }

  function queryFirstText(selectors, rejectStrike) {
    if (typeof document === 'undefined') return { text: '', matchedSelector: null };
    for (const sel of selectors) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          if (!el || !el.textContent) continue;
          const txt = el.textContent.trim();
          if (txt.length <= 1) continue;
          if (rejectStrike && isStrikeThrough(el)) continue;
          if (rejectStrike && parseINRPrice(txt) <= 0) continue;
          return { text: txt, matchedSelector: sel };
        }
      } catch (e) {
        // Ignore invalid selector
      }
    }
    return { text: '', matchedSelector: null };
  }

  // Universal visible selling-price DOM scan: works on ANY Indian store (Flipkart, Zepto, DailyObjects, Shopify, WooCommerce, etc.)
  function scanVisibleSellingPrice() {
    if (typeof document === 'undefined') return 0;
    const candidates = document.querySelectorAll('div, span, p, strong, b, h2, h3, h4');
    let bestPrice = 0;
    let bestScore = -1;

    for (const el of candidates) {
      if (el.children.length > 2) continue;
      if (isStrikeThrough(el)) continue;

      // Prefer direct text node if element wraps strikethrough MRP in a child span
      let directText = '';
      for (const node of el.childNodes) {
        if (node.nodeType === 3) directText += node.textContent || '';
      }
      const txt = (el.children.length === 0 ? (el.textContent || '') : directText).trim();
      if (!/^(?:MRP\\s*:?\\s*)?(?:₹|Rs\\.?|INR)\\s*[0-9,]+(\\.[0-9]{1,2})?$/i.test(txt)) continue;

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || rect.top < 40 || rect.top > 980) continue;

      const price = parseINRPrice(txt);
      if (price < 20 || price > 2000000) continue;

      const style = window.getComputedStyle(el);
      const fontSize = parseFloat(style.fontSize || '0');
      const fontWeight = parseInt(style.fontWeight || '400', 10) || 400;
      const score = fontSize + (fontWeight >= 600 ? 4 : 0) - rect.top * 0.005;
      if (score > bestScore) {
        bestScore = score;
        bestPrice = price;
      }
    }
    return bestPrice;
  }

  function extractValidImageUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim().replace(/^url\\(["']?/, '').replace(/["']?\\)$/, '');
    if (/^https?:\\/\\//i.test(trimmed) && !/spacer|pixel|blank|transparent|\\.svg(\\?|$)/i.test(trimmed)) {
      return trimmed;
    }
    if (trimmed.startsWith('//') && !/\\.svg(\\?|$)/i.test(trimmed)) {
      return 'https:' + trimmed;
    }
    return '';
  }

  function queryFirstImage(selectors) {
    if (typeof document === 'undefined') return '';
    for (const sel of selectors) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          if (!el) continue;
          const attrSrc =
            el.currentSrc ||
            el.src ||
            (el.getAttribute && (el.getAttribute('data-src') || el.getAttribute('data-original'))) ||
            '';
          const directUrl = extractValidImageUrl(attrSrc);
          if (directUrl) return directUrl;

          if (typeof window !== 'undefined' && window.getComputedStyle) {
            const bg = window.getComputedStyle(el).backgroundImage;
            if (bg && bg !== 'none') {
              const bgMatch = bg.match(/url\\((["']?)(https?:[^"')]+|\\/\\/[^"')]+)\\1\\)/i);
              if (bgMatch && bgMatch[2]) {
                const bgUrl = extractValidImageUrl(bgMatch[2]);
                if (bgUrl) return bgUrl;
              }
            }
          }
        }
      } catch (e) {
        // Ignore invalid selector
      }
    }
    return '';
  }

  function findLargestProductImage() {
    if (typeof document === 'undefined') return '';
    const imgs = document.querySelectorAll('img');
    let bestUrl = '';
    let bestArea = 0;
    for (const img of imgs) {
      const rect = img.getBoundingClientRect();
      if (rect.width < 180 || rect.height < 180 || rect.top < 0 || rect.top > 900) continue;
      const src = extractValidImageUrl(
        img.currentSrc || img.src || img.getAttribute('data-src') || ''
      );
      if (!src || /logo|icon|badge|avatar|sprite/i.test(src)) continue;
      const area = rect.width * rect.height;
      if (area > bestArea) {
        bestArea = area;
        bestUrl = src;
      }
    }
    return bestUrl;
  }

  function hasBuyOrCartButton() {
    if (typeof document === 'undefined') return false;
    const els = document.querySelectorAll('button, a, [role="button"], input[type="submit"]');
    for (const el of els) {
      const txt = (el.textContent || el.value || '').replace(/\\s+/g, ' ').trim();
      if (!txt || txt.length > 42) continue;
      if (/^(add\\s+to\\s+(cart|bag|basket|tote)|buy\\s+now|buy\\s+it\\s+now|order\\s+now|quick\\s+buy|go\\s+to\\s+cart|pre[- ]?order|shop\\s+now)$/i.test(txt)) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 40 && rect.height > 20) return true;
      }
    }
    return false;
  }

  function extractFromJsonLd() {
    if (typeof document === 'undefined') return { isProduct: false, title: '', brand: '', model: '', price: 0, image: '' };
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const parsed = JSON.parse(script.textContent || '');
        const nodes = Array.isArray(parsed) ? parsed : (parsed['@graph'] || [parsed]);
        for (const node of nodes) {
          if (!node) continue;
          const type = String(node['@type'] || '').toLowerCase();
          if (type.includes('product')) {
            const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
            const rawPrice = offers && (offers.price || offers.lowPrice);
            const img = Array.isArray(node.image) ? node.image[0] : node.image;
            const rawBrand = node.brand;
            const brand =
              typeof rawBrand === 'string'
                ? rawBrand.trim()
                : (rawBrand && typeof rawBrand.name === 'string' ? rawBrand.name.trim() : '');
            const rawModel =
              (typeof node.model === 'string' ? node.model.trim() : '') ||
              (typeof node.mpn === 'string' ? node.mpn.trim() : '');
            const rawSku = typeof node.sku === 'string' ? node.sku.trim() : '';
            const currentPath =
              typeof window !== 'undefined' && window.location ? window.location.pathname : '';
            const isInternalStoreId = (val) => {
              if (!val || val.length < 4 || val.length > 24) return true;
              // Reject purely numeric store catalog IDs (e.g. Myntra 32064711, Ajio 469421880, Nykaa 12489103)
              if (/^[0-9]{5,}$/.test(val)) return true;
              if (currentPath && currentPath.includes('/' + val)) return true;
              if (/^(SHO|MOB|ACC|TSH|JNS|SAR|KUR|DRS|STF|TOY|B0[A-Z0-9]{8}|LST|MP00)/i.test(val)) return true;
              if (/^[A-Z0-9]{14,}$/.test(val)) return true;
              return false;
            };
            const usableModel = !isInternalStoreId(rawModel) ? rawModel : '';
            const usableSku = !isInternalStoreId(rawSku) ? rawSku : '';
            return {
              isProduct: true,
              title: typeof node.name === 'string' ? node.name.trim() : '',
              brand: brand,
              model: usableModel || usableSku,
              price: parseINRPrice(rawPrice),
              image: extractValidImageUrl(typeof img === 'string' ? img : (img && img.url ? img.url : ''))
            };
          }
        }
      } catch (e) {
        // Ignore malformed JSON-LD
      }
    }
    return { isProduct: false, title: '', brand: '', model: '', price: 0, image: '' };
  }

  function extractSpecModelHint() {
    if (typeof document === 'undefined') return '';
    const labelRegex = /^(model name|model number|model id|style code|style id|article code|article number|part number|series|product code|character|theme|animal|sub[- ]?type|toy type)$/i;
    const genericValRegex = /^(sneakers?|shoes?|casual shoes?|running shoes?|sports shoes?|soft toys?|plush|plush toys?|stuffed toys?|toys?|dolls?|cotton|polyester|men|women|unisex|boys|girls|kids|baby|infants?|black|white|blue|red|green|pink|yellow|grey|gray|brown|beige|multicolor|multi|na|n\\/a|none|standard|regular|solid|printed|other|others|animal|animals)$/i;

    const cleanCandidate = (val) => {
      const t = String(val || '').replace(/\\s+/g, ' ').trim();
      if (!t || t.length < 3 || t.length > 48) return '';
      if (genericValRegex.test(t)) return '';
      if (/^[0-9]{5,}$/.test(t)) return '';
      if (/^(SHO|MOB|ACC|TSH|JNS|STF|TOY|LST|MP00)[A-Z0-9]{6,}$/i.test(t)) return '';
      return t;
    };

    try {
      const rows = document.querySelectorAll('tr');
      for (const row of rows) {
        const cells = row.querySelectorAll('td, th');
        if (cells.length >= 2) {
          const label = (cells[0].textContent || '').replace(/[:\\s]+$/g, '').trim();
          if (labelRegex.test(label)) {
            const val = cleanCandidate(cells[1].textContent);
            if (val) return val;
          }
        }
      }

      // Flipkart / Myntra div-based specification rows (key div followed by value div)
      const specNodes = document.querySelectorAll('div, dt, span, li');
      let scanned = 0;
      for (const el of specNodes) {
        if (++scanned > 900) break;
        if (el.children.length > 0) continue;
        const txt = (el.textContent || '').replace(/[:\\s]+$/g, '').trim();
        if (!txt || txt.length > 26 || !labelRegex.test(txt)) continue;
        const next = el.nextElementSibling;
        if (next) {
          const val = cleanCandidate(next.textContent);
          if (val) return val;
        }
      }
    } catch (e) {
      // Ignore DOM scan errors
    }
    return '';
  }

  function extractFromMetaTags() {
    if (typeof document === 'undefined') return { isProduct: false, title: '', siteName: '', price: 0, image: '' };
    const ogTitle = safeQuerySelector('meta[property="og:title"]');
    const ogImg = safeQuerySelector('meta[property="og:image"]');
    const ogType = safeQuerySelector('meta[property="og:type"]');
    const ogSite = safeQuerySelector('meta[property="og:site_name"]');
    const metaPrice =
      safeQuerySelector('meta[property="product:price:amount"]') ||
      safeQuerySelector('meta[property="og:price:amount"]');
    const typeVal = ogType && ogType.content ? ogType.content.toLowerCase() : '';
    return {
      isProduct: typeVal.includes('product') || Boolean(metaPrice && metaPrice.content),
      title: ogTitle && ogTitle.content ? ogTitle.content.trim() : '',
      siteName: ogSite && ogSite.content ? ogSite.content.trim() : '',
      price: metaPrice && metaPrice.content ? parseINRPrice(metaPrice.content) : 0,
      image: extractValidImageUrl(ogImg && ogImg.content ? ogImg.content.trim() : '')
    };
  }

  function cleanProductTitle(rawTitle) {
    return String(rawTitle || '')
      .replace(/\\.\\.\\.\\s*(more|less)\\s*$/i, '')
      .replace(/\\s*[-|:]\\s*(Buy|Online|Flipkart|Amazon\\.in|Myntra|Ajio|Croma|Nykaa|Tata CLiQ|Zepto|Blinkit).*$/i, '')
      .replace(/^Buy\\s+/i, '')
      .replace(/\\s+/g, ' ')
      .trim();
  }

  function deriveSiteNameFromHost(hostname) {
    const clean = String(hostname || '')
      .replace(/^www\\.|^m\\.|^shop\\.|^store\\./i, '')
      .split('.')[0];
    if (!clean) return 'Online Store';
    return clean
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }

  function isExcludedNonShoppingHost(hostname) {
    return /(^|\\.)(google\\.com|google\\.co\\.in|youtube\\.com|gmail\\.com|github\\.com|wikipedia\\.org|linkedin\\.com|twitter\\.com|x\\.com|reddit\\.com|whatsapp\\.com|instagram\\.com|facebook\\.com|chatgpt\\.com|openai\\.com|run\\.app)$/i.test(
      hostname || ''
    );
  }

  function isNonProductPath(url) {
    try {
      const parsed = new URL(url);
      const p = parsed.pathname.toLowerCase();
      if (p === '/' || p === '') return true;
      if (/\\/(search|cart|checkout|bag|login|signin|signup|register|account|orders|wishlist|privacy|terms|contact|about|blog|collections\\/?$)/i.test(p)) {
        return true;
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  function isUniversalProductUrl(url) {
    return /\\/(dp|p|pn|prn|pd|product|products|item|buy)(\\/|\\?|$)|[?&](pid|sku|product_id)=/i.test(url || '');
  }

  function getKnownSite() {
    if (typeof window === 'undefined' || !window.location) return null;
    const host = window.location.hostname;
    return SITES.find((s) => s.match.test(host)) || null;
  }

  function getCurrentSite() {
    if (typeof window === 'undefined' || !window.location) return null;
    const host = window.location.hostname;
    if (!host || isExcludedNonShoppingHost(host)) return null;

    const known = getKnownSite();
    if (known) return known;

    // Universal Indian shopping website fallback (DailyObjects, boAt, Lenskart, Shopify, D2C, etc.)
    const meta = extractFromMetaTags();
    const derivedName = meta.siteName || deriveSiteNameFromHost(host);
    const id = host.replace(/^www\\./i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return {
      id: id || 'store',
      name: derivedName,
      isUniversal: true,
      titleSelectors: ['h1', '[itemprop="name"]', '[class*="product-title"]', '[class*="productName"]'],
      priceSelectors: ['[itemprop="price"]', '[class*="selling-price"]', '[class*="offer-price"]', '[class*="sale-price"]'],
      imageSelectors: ['img[itemprop="image"]', '[class*="product"] img']
    };
  }

  function isShoppingSite() {
    return Boolean(getCurrentSite());
  }

  function detectProduct() {
    const site = getCurrentSite();
    if (!site || typeof document === 'undefined') return null;

    const href = window.location.href;
    const jsonLd = extractFromJsonLd();
    const meta = extractFromMetaTags();

    // Known marketplaces: enforce their exact product-page URL rules so search/filter lists are skipped
    if (!site.isUniversal && site.isProductUrl && !site.isProductUrl(href)) {
      console.log('[NetCheapest][Detector] Search/filter page detected (not an individual product page):', href);
      return null;
    }

    // Universal websites (DailyObjects, boAt, Lenskart, Shopify, D2C, etc.):
    // Verify this is genuinely an individual product page (not a homepage/cart/search/news article)
    if (site.isUniversal) {
      if (isNonProductPath(href) && !jsonLd.isProduct) {
        return null;
      }
      const hasProductSignal =
        jsonLd.isProduct ||
        meta.isProduct ||
        hasBuyOrCartButton() ||
        isUniversalProductUrl(href);
      if (!hasProductSignal) {
        return null;
      }
    }

    const domTitle = queryFirstText(site.titleSelectors, false);
    const domPrice = queryFirstText(site.priceSelectors, true);
    const domImage = queryFirstImage(site.imageSelectors);

    let title = domTitle.text || jsonLd.title || meta.title;
    let detectedBrand = jsonLd.brand || '';
    if (site.id === 'myntra') {
      const brandEl = safeQuerySelector('.pdp-title');
      const nameEl = safeQuerySelector('.pdp-name');
      if (brandEl && brandEl.textContent.trim()) {
        detectedBrand = brandEl.textContent.trim();
      }
      if (brandEl && nameEl) {
        title = (brandEl.textContent.trim() + ' ' + nameEl.textContent.trim()).trim();
      }
      // Strip trailing Myntra breadcrumb/category echoes like "Soft Toys and Dolls" when "Soft Toy" is already in title
      title = title.replace(/\\s+Soft\\s+Toys\\s+and\\s+Dolls\\s*$/i, '').trim();
    }
    if (!title && document.title) {
      title = document.title;
    }
    title = cleanProductTitle(title);

    // On official D2C brand stores (e.g. dailyobjects.com), h1 often omits the brand name.
    // Prepending the brand ensures cross-site searches match Zepto, Amazon.in & Flipkart accurately!
    const brandHint = detectedBrand || (site.isUniversal ? site.name : '');
    if (
      brandHint &&
      brandHint.length >= 2 &&
      brandHint.length <= 30 &&
      !/^(online store|shop|store|india)$/i.test(brandHint) &&
      !title.toLowerCase().includes(brandHint.toLowerCase().replace(/\\s+/g, '')) &&
      !title.toLowerCase().includes(brandHint.toLowerCase())
    ) {
      title = (brandHint + ' ' + title).trim();
    }

    // Enrich generic marketplace titles (e.g. "NIKE Sneakers For Men (Black , 8)") with hidden
    // real Model Name / Style Code (never numeric store IDs, never splitting multi-word brands!).
    const modelHint = jsonLd.model || extractSpecModelHint();
    if (
      modelHint &&
      modelHint.length >= 3 &&
      !/^[0-9]+$/.test(modelHint.replace(/[^a-z0-9]/gi, '')) &&
      !title.toLowerCase().includes(modelHint.toLowerCase())
    ) {
      const compactTitle = title.toLowerCase().replace(/[^a-z0-9]/g, '');
      const compactHint = modelHint.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (compactHint.length >= 3 && !compactTitle.includes(compactHint)) {
        title = (title + ' ' + modelHint).trim();
      }
    }

    if (!title || title.length < 3) {
      console.log('[NetCheapest][Detector] Could not detect a product title on', site.name);
      return null;
    }

    // Strict priority: visible DOM selling price -> visible ₹ scan -> JSON-LD price -> meta price
    let currentPrice = parseINRPrice(domPrice.text);
    let priceSource = domPrice.matchedSelector;
    if (!currentPrice) {
      currentPrice = scanVisibleSellingPrice();
      priceSource = currentPrice ? 'visible-dom-scan' : 'none';
    }
    if (!currentPrice && jsonLd.price > 0) {
      currentPrice = jsonLd.price;
      priceSource = 'json-ld';
    }
    if (!currentPrice && meta.price > 0) {
      currentPrice = meta.price;
      priceSource = 'meta';
    }

    if (currentPrice <= 0) {
      return null;
    }

    const bestImage =
      (site.isUniversal ? (meta.image || jsonLd.image || findLargestProductImage() || domImage) : (domImage || jsonLd.image || meta.image || findLargestProductImage())) || '';

    const product = {
      title: title,
      brand: brandHint,
      currentPrice: currentPrice,
      price: currentPrice,
      image: bestImage,
      siteId: site.id,
      siteName: site.name,
      url: href
    };

    console.log('[NetCheapest][Detector] Step 1 - Exact product detected (v2.2.0 universal):', {
      site: site.name,
      universal: Boolean(site.isUniversal),
      brand: product.brand,
      title: product.title,
      priceSource: priceSource,
      currentPrice: product.currentPrice,
      hasImage: Boolean(product.image)
    });

    return product;
  }

  root.NetCheapestDetector = {
    SITES: SITES,
    parseINRPrice: parseINRPrice,
    isShoppingSite: isShoppingSite,
    detectProduct: detectProduct
  };
})(typeof self !== 'undefined' ? self : window);
`;

const COMPARISON_ENGINE_JS = `/**
 * NetCheapest India - Exact-Product Real Price Comparison Engine
 * FIXED v1.4.0:
 *  - ZERO fake/estimated multiplier prices! Never invents a ₹6,000 price for a ₹3,000 product.
 *  - Only includes verified exact-match offers from other stores that have a real price AND direct product page URL.
 *  - If another store has the EXACT SAME product at a strictly lower price (< currentPrice), highlights ONLY that deal and redirects directly to that specific product page.
 *  - If no other store has a cheaper verified exact match, clearly reports:
 *    "This is the lowest price available across all sites" using the opened product's exact price.
 */
(function (root) {
  const STORES = {
    flipkart: { name: 'Flipkart', search: (q) => 'https://www.flipkart.com/search?q=' + encodeURIComponent(q) },
    amazon: { name: 'Amazon.in', search: (q) => 'https://www.amazon.in/s?k=' + encodeURIComponent(q) },
    zepto: { name: 'Zepto', search: (q) => 'https://www.zepto.com/search?query=' + encodeURIComponent(q) },
    blinkit: { name: 'Blinkit', search: (q) => 'https://blinkit.com/s/?q=' + encodeURIComponent(q) },
    instamart: { name: 'Swiggy Instamart', search: (q) => 'https://www.swiggy.com/instamart/search?custom_back=true&query=' + encodeURIComponent(q) },
    myntra: { name: 'Myntra', search: (q) => 'https://www.myntra.com/' + q.trim().replace(/\\s+/g, '-').toLowerCase() },
    ajio: { name: 'Ajio', search: (q) => 'https://www.ajio.com/search/?text=' + encodeURIComponent(q) },
    tatacliq: { name: 'Tata CLiQ', search: (q) => 'https://www.tatacliq.com/search/?searchCategory=all&text=' + encodeURIComponent(q) },
    croma: { name: 'Croma', search: (q) => 'https://www.croma.com/searchB?q=' + encodeURIComponent(q) },
    reliancedigital: { name: 'Reliance Digital', search: (q) => 'https://www.reliancedigital.in/search?q=' + encodeURIComponent(q) },
    nykaa: { name: 'Nykaa', search: (q) => 'https://www.nykaa.com/search/result/?q=' + encodeURIComponent(q) },
    tirabeauty: { name: 'Tira Beauty', search: (q) => 'https://www.tirabeauty.com/products/?q=' + encodeURIComponent(q) },
    nykaafashion: { name: 'Nykaa Fashion', search: (q) => 'https://www.nykaafashion.com/catalogsearch/result/?q=' + encodeURIComponent(q) },
    jiomart: { name: 'JioMart', search: (q) => 'https://www.jiomart.com/search/' + encodeURIComponent(q) },
    meesho: { name: 'Meesho', search: (q) => 'https://www.meesho.com/search?q=' + encodeURIComponent(q) },
    vijaysales: { name: 'Vijay Sales', search: (q) => 'https://www.vijaysales.com/search/' + encodeURIComponent(q) }
  };

  const STOP_WORDS = new Set([
    'with', 'for', 'and', 'the', 'new', 'latest', 'india', 'indian', 'pack', 'combo',
    'set', 'men', 'mens', 'women', 'womens', 'unisex', 'boys', 'girls', 'kids', 'kid',
    'boy', 'girl', 'ladies', 'lady', 'female', 'male', 'baby', 'babies', 'toddler',
    'toddlers', 'infant', 'ideal', 'gift', 'gifts', 'month', 'months', 'year', 'years',
    'cm', 'mm', 'pcs', 'piece', 'pieces', 'label', 'brand', 'collection', 'style',
    'stylish', 'trendy', 'fashion', 'fashionable', 'designer', 'fancy', 'luxury',
    'elegant', 'classy', 'beautiful', 'gorgeous', 'modern', 'casual', 'casuals', 'formal',
    'festive', 'party', 'partywear', 'wedding', 'bridal', 'evening', 'daily', 'adult', 'adults',
    'everyday', 'office', 'college', 'travel', 'regular', 'wear', 'occasion',
    'hand', 'shoulder', 'crossbody', 'chain', 'strap', 'straps', 'detachable',
    'adjustable', 'removable', 'convertible', 'spacious', 'compact', 'flap', 'zip',
    'zipper', 'zippered', 'pocket', 'pockets', 'compartment', 'compartments',
    'closure', 'clasp', 'buckle', 'lock', 'material', 'faux', 'vegan', 'matte',
    'glossy', 'shiny', 'shimmer', 'sparkle', 'metallic', 'textured', 'printed',
    'solid', 'plain', 'embossed', 'embroidered', 'beaded', 'satin', 'silk', 'jute',
    'canvas', 'nylon', 'denim', 'wool', 'linen', 'rayon', 'chiffon', 'georgette', 'viscose',
    'black', 'white', 'blue', 'red', 'green', 'pink', 'grey', 'gray', 'silver', 'gold',
    'golden', 'champagne', 'beige', 'brown', 'navy', 'olive', 'yellow', 'orange',
    'purple', 'maroon', 'burgundy', 'cream', 'ivory', 'peach', 'teal', 'tan',
    'lavender', 'rosegold', 'multicolor', 'multi',
    'colour', 'color', 'size', 'buy', 'online', 'best', 'price', 'from', 'official',
    'warranty', 'free', 'shipping', 'inch', 'more', 'less', 'original', 'genuine',
    'comfort', 'comfortable', 'lightweight', 'breathable', 'support', 'premium',
    'lace', 'laceup', 'foam', 'soft', 'cushion', 'sole', 'tech', 'upto', 'compatible',
    'pu', 'ball', 'certified', 'aluminium', 'aluminum', 'titanium', 'mah', 'leather', 'cotton',
    'polyester', 'synthetic', 'mesh', 'rubber', 'magnetic', 'portable', 'fast', 'charging',
    'slim', 'durable', 'edition', 'cute', 'super', 'huggable', 'washable', 'quality',
    'plush', 'stuffed', 'plushie', 'cuddly', 'lovable', 'adorable', 'extra',
    'summers', 'summer', 'winter', 'monsoon', 'cast', 'broad', 'spectrum', 'uva', 'uvb',
    'protection', 'protect', 'protects', 'aloe', 'juice', 'cools', 'cooling', 'hydrates',
    'hydrating', 'hydration', 'hours', 'hour', 'hrs', 'hr', 'fruity', 'floral', 'fragrance',
    'scent', 'scented', 'non', 'greasy', 'sticky', 'water', 'resistant', 'waterproof',
    'sweatproof', 'dermatologically', 'tested', 'clinically', 'proven', 'paraben', 'sulphate',
    'sulfate', 'cruelty', 'free', 'natural', 'organic', 'pure', 'glow', 'glowing', 'brightening',
    'radiant', 'smooth', 'nourishing', 'moisturising', 'moisturizing', 'instant', 'absorption',
    'quick', 'absorbing', 'sheer', 'invisible', 'finish', 'dewy', 'tan', 'removal',
    'types', 'type', 'oily', 'dry', 'sensitive', 'combination', 'normal', 'enriched', 'infused',
    'pa', 'body', 'face', 'care', 'personal', 'bath', 'essentials', 'essential', 'skin', 'all'
  ]);

  const GENERIC_CATEGORY_WORDS = new Set([
    'shoe', 'shoes', 'running', 'sports', 'sport', 'walking', 'casual', 'sneaker', 'sneakers',
    'sandal', 'sandals', 'slipper', 'slippers', 'boot', 'boots', 'footwear', 'training', 'gym',
    'heel', 'heels', 'flat', 'flats', 'wedge', 'wedges', 'loafer', 'loafers', 'mule', 'mules',
    'moccasin', 'oxford', 'derby', 'clog', 'clogs', 'flipflop', 'flipflops', 'chappal', 'jutti',
    'mojari', 'kolhapuri',
    'shirt', 'tshirt', 'kurta', 'kurti', 'dress', 'saree', 'jeans', 'trouser', 'trousers',
    'jacket', 'hoodie', 'top', 'skirt', 'palazzo', 'anarkali', 'ethnic', 'clothing',
    'lehenga', 'blouse', 'gown', 'jumpsuit', 'romper', 'shrug', 'cardigan', 'sweater',
    'sweatshirt', 'blazer', 'coat', 'tunic', 'camisole', 'legging', 'leggings', 'jegging',
    'jeggings', 'short', 'shorts', 'trackpant', 'trackpants', 'jogger', 'joggers', 'pyjama',
    'pajama', 'nightwear', 'lingerie', 'innerwear', 'activewear', 'swimwear',
    'headphone', 'headphones', 'earphone', 'earphones', 'earbuds', 'earbud', 'wireless', 'bluetooth', 'over', 'ear',
    'speaker', 'watch', 'smartwatch', 'phone', 'smartphone', 'mobile', 'laptop', 'tablet',
    'charger', 'powerbank', 'power', 'bank', 'cable',
    'bag', 'bags', 'backpack', 'backpacks', 'wallet', 'wallets', 'clutch', 'clutches',
    'purse', 'purses', 'handbag', 'handbags', 'sling', 'slingbag', 'tote', 'satchel',
    'potli', 'wristlet', 'pouch', 'pouches', 'messenger', 'duffel', 'duffle', 'luggage',
    'suitcase', 'trolley', 'briefcase', 'shoulderbag', 'cardholder', 'organizer',
    'belt', 'belts', 'sunglasses', 'eyewear', 'goggles', 'cap', 'caps', 'hat', 'hats',
    'scarf', 'stole', 'shawl', 'dupatta', 'gloves', 'socks', 'umbrella',
    'earring', 'earrings', 'necklace', 'necklaces', 'bracelet', 'bracelets', 'bangle', 'bangles',
    'pendant', 'anklet', 'mangalsutra', 'choker', 'brooch', 'jewellery', 'jewelry',
    'serum', 'cream', 'lotion', 'sunscreen', 'cleanser', 'shampoo', 'perfume', 'lipstick',
    'toy', 'toys', 'doll', 'dolls', 'play', 'game', 'games', 'item', 'product', 'animal', 'animals',
    'box', 'case', 'cover', 'holder', 'stand', 'bottle', 'flask', 'mug', 'cup', 'tumbler', 'container', 'jar'
  ]);

  // Distinct model lines, hardware tiers, structural bag designs, conflicting materials & toy/product subjects that must NOT appear on only one side!
  const DISTINCT_LINE_OR_TIER_WORDS = new Set([
    'pro', 'plus', 'ultra', 'max', 'mini', 'lite', 'se', 'fe', 'xl', 'xxl', 'neo', 'edge', 'prime',
    'sb', 'alleyoop', 'dunk', 'blazer', 'pegasus', 'court', 'revolution', 'downshifter', 'vomero',
    'metcon', 'jordan', 'cortez', 'waffle', 'killshot', 'huarache', 'vapor', 'zoom', 'nitro',
    'terminator', 'quest', 'structure', 'winflo', 'invincible', 'infinity', 'promina', 'gamma',
    'ebernon', 'royale', 'vision', 'legacy', 'defy', 'renew', 'initiator', 'monarch', 'tanjun',
    'presto', 'airmax', 'vapormax', 'superstar', 'stan', 'samba', 'gazelle', 'ultraboost', 'nmd',
    'suede', 'rsx', 'palermo', 'speedcat', 'caven', 'smash', 'carina', 'classic', 'club',
    'quilted', 'potli', 'velvet', 'sequin', 'sequined', 'glitter', 'pearl', 'leaf', 'scarf', 'handle',
    'wooden', 'wood', 'mdf', 'plastic', 'metal', 'sorter', 'stacking', 'puzzle', 'reversible',
    'blocks', 'block', 'wheels', 'wheel', 'push', 'pull', 'rattle', 'musical', 'remote',
    'teether', 'ruler', 'montessori', 'tower', 'abacus', 'board',
    'car', 'truck', 'train', 'plane', 'teddy', 'bear', 'octopus', 'unicorn', 'elephant',
    'bunny', 'rabbit', 'dinosaur', 'dino', 'dog', 'puppy', 'cat', 'kitty', 'panda', 'penguin',
    'shark', 'whale', 'monkey', 'lion', 'tiger', 'duck', 'frog', 'giraffe', 'dolphin', 'turtle',
    'horse', 'fox', 'owl', 'avocado', 'peas', 'pod', 'alligator', 'pillow', 'blanket', 'ring', 'rings'
  ]);

  const PLURAL_NORM_MAP = {
    toys: 'toy', dolls: 'doll', shoes: 'shoe', sneakers: 'sneaker', sandals: 'sandal',
    slippers: 'slipper', boots: 'boot', heels: 'heel', flats: 'flat', loafers: 'loafer',
    shirts: 'shirt', tshirts: 'tshirt', kurtas: 'kurta', kurtis: 'kurti', dresses: 'dress',
    sarees: 'saree', jackets: 'jacket', hoodies: 'hoodie', trousers: 'trouser',
    headphones: 'headphone', earphones: 'earphone', earbuds: 'earbud', speakers: 'speaker',
    watches: 'watch', phones: 'phone', laptops: 'laptop', bags: 'bag', backpacks: 'backpack',
    clutches: 'clutch', purses: 'purse', handbags: 'handbag', wallets: 'wallet', pouches: 'pouch',
    earrings: 'earring', necklaces: 'necklace', bracelets: 'bracelet', bangles: 'bangle',
    belts: 'belt', caps: 'cap', hats: 'hat', serums: 'serum', creams: 'cream', animals: 'animal'
  };

  const COLOR_ALIAS_MAP = {
    black: 'black', jetblack: 'black', onyx: 'black', charcoal: 'black', obsidian: 'black',
    white: 'white', ivory: 'white', offwhite: 'white', cream: 'white',
    gold: 'gold', golden: 'gold', champagne: 'gold', rosegold: 'gold', bronze: 'gold', copper: 'gold',
    silver: 'silver', chrome: 'silver', platinum: 'silver',
    brown: 'brown', tan: 'brown', camel: 'brown', coffee: 'brown', chocolate: 'brown', khaki: 'brown', beige: 'brown', taupe: 'brown',
    red: 'red', maroon: 'red', burgundy: 'red', wine: 'red', crimson: 'red', cherry: 'red',
    pink: 'pink', rose: 'pink', blush: 'pink', magenta: 'pink', fuchsia: 'pink', peach: 'pink', coral: 'pink',
    blue: 'blue', navy: 'blue', indigo: 'blue', cobalt: 'blue', turquoise: 'blue', teal: 'blue', cyan: 'blue',
    green: 'green', olive: 'green', emerald: 'green', mint: 'green', sage: 'green', lime: 'green',
    yellow: 'yellow', mustard: 'yellow', lemon: 'yellow',
    orange: 'orange', rust: 'orange', terracotta: 'orange',
    purple: 'purple', violet: 'purple', lavender: 'purple', lilac: 'purple',
    grey: 'grey', gray: 'grey', slate: 'grey', ash: 'grey'
  };

  const VISUAL_FASHION_CATEGORY_RE = /\\b(clutch|clutches|purse|purses|handbag|handbags|bag|bags|sling|tote|potli|wallet|pouch|dress|saree|kurta|kurti|lehenga|shirt|tshirt|top|jacket|jeans|shoe|sneaker|heel|sandal|loafer|earring|necklace|bracelet|bangle|jewellery|jewelry|scarf|dupatta|lipstick|mascara|eyeliner|kajal|nail|polish)\\b/i;

  function parseINRPrice(str) {
    if (!str) return 0;
    const m = String(str).match(/([0-9]{1,3}(?:,[0-9]{2,3})+|\\d+)(?:\\.([0-9]{1,2}))?/);
    if (!m) return 0;
    return parseFloat(m[1].replace(/,/g, '')) || 0;
  }

  function formatINR(value) {
    const safe = Math.max(0, Math.round(Number(value) || 0));
    return '₹' + new Intl.NumberFormat('en-IN').format(safe);
  }

  function decodeBasicEntities(str) {
    return String(str || '')
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) ? String.fromCharCode(code) : ' ';
      })
      .replace(/&#(\\d+);/g, (_, dec) => {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) ? String.fromCharCode(code) : ' ';
      })
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&nbsp;/g, ' ');
  }

  function normalizeBrandAndAccents(str) {
    return decodeBasicEntities(str)
      .normalize('NFD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .toLowerCase()
      .replace(/['’]s\\b/g, '')
      .replace(/\\b([a-z])['’]([a-z]{2,})\\b/g, '$1$2')
      .replace(/['’]/g, '');
  }

  function foldDoubleLetters(token) {
    const s = String(token || '').toLowerCase();
    if (s.length < 4 || /\\d/.test(s)) return s;
    return s.replace(/([a-z])\\1+/g, '$1');
  }

  function levenshteinWithin(a, b, maxDist) {
    if (a === b) return 0;
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;
    if (la === 0) return lb;
    if (lb === 0) return la;
    let prev = new Array(lb + 1);
    let curr = new Array(lb + 1);
    for (let j = 0; j <= lb; j++) prev[j] = j;
    for (let i = 1; i <= la; i++) {
      curr[0] = i;
      let rowMin = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= lb; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        const v = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        curr[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > maxDist) return maxDist + 1;
      const tmp = prev;
      prev = curr;
      curr = tmp;
    }
    return prev[lb];
  }

  function tokensFuzzyMatch(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (/\\d/.test(a) || /\\d/.test(b)) return false;
    if (foldDoubleLetters(a) === foldDoubleLetters(b)) return true;
    const minLen = Math.min(a.length, b.length);
    if (minLen < 4 || a[0] !== b[0]) return false;
    return levenshteinWithin(a, b, minLen >= 7 ? 2 : 1) <= (minLen >= 7 ? 2 : 1);
  }

  function isInternalTrailingBatchCode(token, rawTitle) {
    if (!token) return false;
    const t = String(token).toLowerCase();
    const looksLikeBatch =
      /^b0[a-z0-9]{8}$/.test(t) ||
      (/^[a-z]{1,3}\\d{4,7}$/.test(t) && !/^(rtx|gtx|rx|wh|wf|mdr|eos|zfc|ilce|s\\d|m\\d|a\\d)/i.test(t));
    if (!looksLikeBatch) return false;
    const lowerRaw = normalizeBrandAndAccents(rawTitle);
    const pos = lowerRaw.lastIndexOf(t);
    const words = lowerRaw.split(/\\s+/).filter(Boolean);
    if (words.length >= 6 && pos >= lowerRaw.length * 0.62) return true;
    if (new RegExp('\\\\b\\\\d+(?:ml|gm|g|kg|l|oz)\\\\s+' + t + '\\\\b', 'i').test(lowerRaw)) return true;
    return false;
  }

  function extractStructuredAttrs(rawTitle) {
    const norm = normalizeBrandAndAccents(rawTitle);
    let quantity = '';
    const volM = norm.match(/\\b(\\d+(?:\\.\\d+)?)\\s*(ml|l|ltr|litre|liter|gm|gms|gram|grams|g|kg|oz)\\b/i);
    if (volM) {
      const num = parseFloat(volM[1]);
      let unit = volM[2].toLowerCase();
      if (unit === 'gm' || unit === 'gms' || unit === 'gram' || unit === 'grams') unit = 'g';
      if (unit === 'ltr' || unit === 'litre' || unit === 'liter') unit = 'l';
      if (Number.isFinite(num) && num > 0) {
        if (unit === 'l' && num <= 5) quantity = Math.round(num * 1000) + 'ml';
        else if (unit === 'kg' && num <= 5) quantity = Math.round(num * 1000) + 'g';
        else quantity = num + unit;
      }
    }
    let spf = '';
    const spfM = norm.match(/\\bspf[\\s-]*(\\d{1,3})\\b/i);
    if (spfM) spf = 'spf' + spfM[1];
    let storage = '';
    let ram = '';
    const stRe = /\\b(\\d+)\\s*(gb|tb)\\b/gi;
    let stM;
    while ((stM = stRe.exec(norm)) !== null) {
      const v = Number(stM[1]);
      const u = stM[2].toLowerCase();
      if (u === 'tb' || v >= 32) {
        if (!storage) storage = v + u;
      } else if (u === 'gb' && v >= 2 && v <= 24) {
        if (!ram) ram = v + 'gb';
      }
    }
    let size = '';
    const numSizeM = norm.match(/\\b(uk|us|eu|ind)[\\s-]*(\\d{1,2}(?:\\.5)?)\\b/i);
    if (numSizeM) {
      size = numSizeM[1].toLowerCase() + numSizeM[2];
    } else {
      const appSizeM = norm.match(/\\bsize[\\s:-]*(xs|s|m|l|xl|xxl|xxxl|2xl|3xl|\\d{1,2})\\b/i);
      if (appSizeM) size = 'size' + appSizeM[1].toLowerCase();
    }
    let packCount = '';
    const packM = norm.match(/\\b(?:pack|set|combo)\\s+of\\s+(\\d{1,2})\\b/i);
    if (packM && Number(packM[1]) > 1) packCount = 'pack' + packM[1];
    return { quantity, spf, storage, ram, size, packCount };
  }

  function hasConflictingSpecs(a, b) {
    if (a.quantity && b.quantity && a.quantity !== b.quantity) return true;
    if (a.spf && b.spf && a.spf !== b.spf) return true;
    if (a.storage && b.storage && a.storage !== b.storage) return true;
    if (a.ram && b.ram && a.ram !== b.ram) return true;
    if (a.size && b.size && a.size !== b.size) return true;
    if (a.packCount && b.packCount && a.packCount !== b.packCount) return true;
    return false;
  }

  function extractColorGroups(text) {
    const norm = normalizeBrandAndAccents(text)
      .replace(/\\brose\\s+gold\\b/g, 'rosegold')
      .replace(/\\boff[\\s-]+white\\b/g, 'offwhite')
      .replace(/\\bjet[\\s-]+black\\b/g, 'jetblack')
      .replace(/[^a-z0-9\\s]/g, ' ');
    const words = norm.split(/\\s+/).filter(Boolean);
    const groups = new Set();
    for (const w of words) {
      if (COLOR_ALIAS_MAP[w]) groups.add(COLOR_ALIAS_MAP[w]);
    }
    return groups;
  }

  function hasConflictingColor(sourceTitle, candidateTitle) {
    const srcColors = extractColorGroups(sourceTitle);
    const candColors = extractColorGroups(candidateTitle);
    if (srcColors.size > 0 && candColors.size > 0) {
      for (const c of srcColors) {
        if (candColors.has(c)) return false;
      }
      return true;
    }
    if (srcColors.size === 0 && candColors.size > 0 && VISUAL_FASHION_CATEGORY_RE.test(sourceTitle + ' ' + candidateTitle)) {
      return true;
    }
    return false;
  }

  function isOptionalVolumeOrWeightToken(t) {
    return /^\\d+(?:\\.\\d+)?(?:ml|gm|gms|g|kg|l|oz|cm|mm|inch)$/i.test(t);
  }

  function extractCoreTitle(title) {
    let s = decodeBasicEntities(title)
      .replace(/\\.\\.\\.\\s*(more|less)\\s*$/i, '')
      .replace(/\\s+/g, ' ')
      .trim();
    const pipeParts = s.split(/\\s*\\|\\s*/);
    if (pipeParts.length > 1) {
      const kept = [pipeParts[0]];
      for (let i = 1; i < pipeParts.length; i++) {
        const specs = pipeParts[i].match(/\\b(\\d+(?:\\.\\d+)?\\s*(?:ml|gm|gms|grams|g|kg|l|ltr|gb|tb|oz)|spf\\s*\\d+|pa\\+{1,4})\\b/gi);
        if (specs) kept.push(specs.join(' '));
      }
      s = kept.join(' ');
    }
    return s.replace(/\\s+/g, ' ').trim();
  }

  function isSignificantModelNumber(tok) {
    const s = String(tok || '').trim();
    if (!/^\\d{1,2}$/.test(s)) return false;
    if (s === '07') return true;
    const n = Number(s);
    return Number.isInteger(n) && n >= 1 && n <= 25;
  }

  function tokenizeTitle(title) {
    const core = extractCoreTitle(title);
    const raw = normalizeBrandAndAccents(core)
      .replace(/\\bspf[\\s-]+(\\d{1,3})\\b/gi, 'spf$1')
      .replace(/\\b(?:up\\s*to\\s+)?\\d+\\s*(?:hours?|hrs?|days?|months?|years?|yrs?)\\b/gi, ' ')
      .replace(/\\b(?:pack|set|combo)\\s+of\\s+\\d{1,2}\\b/gi, ' ')
      .replace(/\\b(?:uk|us|eu|ind|size)[\\s:-]*\\d{1,2}(?:\\.5)?\\b/gi, ' ')
      .replace(/\\b\\d+\\s*(?:pcs|pieces?|units?|pairs?)\\b/gi, ' ')
      .replace(/(\\d+(?:\\.\\d+)?)\\s+(gb|tb|mb|ml|gm|gms|g|kg|l|oz|cm|mm|hz|w|mah|inch)\\b/gi, '$1$2')
      .replace(/(\\d+)\\.(\\d+)(ml|gm|g|kg|oz|cm|mm|inch)\\b/gi, '$1$2$3')
      .replace(/([a-z])-([a-z])/g, '$1 $2')
      .replace(/[()\\[\\],|/\\+]+/g, ' ')
      .replace(/[^a-z0-9\\s]+/g, ' ')
      .split(/\\s+/)
      .map((t) => PLURAL_NORM_MAP[t] || t)
      .filter((t) => (t.length >= 2 || /^\\d$/.test(t)) && !STOP_WORDS.has(t))
      .filter((t) => !isInternalTrailingBatchCode(t, title));

    const seen = new Set();
    const out = [];
    for (const t of raw) {
      if (!seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    }
    return out;
  }

  function getSpecificModelTokens(title, brandHint) {
    const tokens = tokenizeTitle(title);
    if (tokens.length <= 1) return [];
    const brandWords = brandHint && typeof brandHint === 'string' && brandHint.trim().length >= 2
      ? new Set(normalizeBrandAndAccents(brandHint).replace(/[^a-z0-9\\s]/g, ' ').trim().split(/\\s+/).filter(Boolean))
      : new Set([tokens[0]]);
    return tokens
      .slice(1)
      .filter((t) => !brandWords.has(t) && !GENERIC_CATEGORY_WORDS.has(t) && !isOptionalVolumeOrWeightToken(t) && !/^spf\\d+$/i.test(t) && (t.length >= 3 || isSignificantModelNumber(t) || (/[0-9]/.test(t) && t.length >= 2)));
  }

  function hasSpecificModelIdentifier(title, brandHint) {
    return getSpecificModelTokens(title, brandHint).length > 0;
  }

  function buildCanonicalId(title, brandHint) {
    const tokens = tokenizeTitle(title);
    const attrs = extractStructuredAttrs(title);
    const brandRaw = (brandHint
      ? normalizeBrandAndAccents(brandHint).replace(/[^a-z0-9\\s]/g, ' ').trim().split(/\\s+/)[0]
      : '') || tokens[0] || '';
    const brandFolded = foldDoubleLetters(brandRaw);
    const specRaw = tokens.filter((t) =>
      t !== brandRaw &&
      foldDoubleLetters(t) !== brandFolded &&
      !GENERIC_CATEGORY_WORDS.has(t) &&
      !isOptionalVolumeOrWeightToken(t) &&
      !/^spf\\d+$/i.test(t) &&
      !/^\\d+(?:gb|tb)$/i.test(t) &&
      !(/^\\d{1,2}$/.test(t) && !isSignificantModelNumber(t)) &&
      (t.length >= 3 || isSignificantModelNumber(t) || /\\d/.test(t))
    );
    const specFolded = Array.from(new Set(specRaw.map(foldDoubleLetters))).sort();
    const parts = [];
    if (brandFolded) parts.push(brandFolded);
    if (specFolded.length > 0) {
      parts.push.apply(parts, specFolded.slice(0, 6));
    } else {
      parts.push.apply(parts, tokens.filter((t) => GENERIC_CATEGORY_WORDS.has(t)).slice(0, 2));
      const colors = Array.from(extractColorGroups(title));
      if (colors.length > 0) parts.push(colors[0]);
    }
    if (attrs.spf) parts.push(attrs.spf);
    if (attrs.ram) parts.push(attrs.ram);
    if (attrs.storage) parts.push(attrs.storage);
    if (attrs.quantity) parts.push(attrs.quantity);
    if (attrs.packCount) parts.push(attrs.packCount);
    return parts.join('-').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 115) || 'product';
  }

  function buildNormalizedSearchQueries(title, brandHint) {
    const tokens = tokenizeTitle(title);
    const attrs = extractStructuredAttrs(title);
    const specific = getSpecificModelTokens(title, brandHint);
    const brand = (brandHint
      ? normalizeBrandAndAccents(brandHint).replace(/[^a-z0-9\\s]/g, ' ').trim().split(/\\s+/)[0]
      : '') || tokens[0] || '';
    const catTok = tokens.find((t) => GENERIC_CATEGORY_WORDS.has(t)) || '';
    const queries = [];
    const add = (q) => {
      const c = String(q || '').replace(/[^a-zA-Z0-9\\s-]/g, ' ').replace(/\\s+/g, ' ').trim();
      if (c.length < 3) return;
      if (!queries.some((e) => e.toLowerCase() === c.toLowerCase())) queries.push(c);
    };
    const topSpec = specific.slice(0, 5);
    add([brand].concat(topSpec, [attrs.spf ? attrs.spf.replace(/^spf(\\d+)$/i, 'spf $1') : '', attrs.storage || '', attrs.quantity || '']).filter(Boolean).join(' '));
    add([brand].concat(topSpec.slice(0, 4), [catTok]).filter(Boolean).join(' '));
    const altSpec = topSpec.map((t) => (t === 'lily' ? 'lilly' : (t === 'lilly' ? 'lily' : t)));
    if (altSpec.join(' ') !== topSpec.join(' ')) {
      add([brand].concat(altSpec, [attrs.quantity || '']).filter(Boolean).join(' '));
    }
    if (topSpec.length >= 2) {
      add([brand].concat(topSpec.slice(0, 3)).filter(Boolean).join(' '));
    }
    return queries.slice(0, 4);
  }

  /**
   * Canonical fuzzy, spelling-tolerant, quantity-aware, color-safe product matcher (v2.7.0).
   */
  function scoreProductMatch(sourceTitle, candidateTitle) {
    if (hasConflictingColor(sourceTitle, candidateTitle)) return 0;

    const srcAttrs = extractStructuredAttrs(sourceTitle);
    const candAttrs = extractStructuredAttrs(candidateTitle);
    if (hasConflictingSpecs(srcAttrs, candAttrs)) return 0;

    const srcTokens = tokenizeTitle(sourceTitle);
    const candTokens = tokenizeTitle(candidateTitle);
    if (srcTokens.length === 0 || candTokens.length === 0) return 0;

    const srcFoldedSet = new Set(srcTokens.map(foldDoubleLetters));
    const candFoldedSet = new Set(candTokens.map(foldDoubleLetters));
    const srcJoined = srcTokens.join(' ');
    const compactSrc = srcJoined.replace(/[-\\s]/g, '');
    const candJoined = candTokens.join(' ');
    const compactCand = candJoined.replace(/[-\\s]/g, '');

    const brand = srcTokens[0];
    const brandOk =
      candTokens.some((ct) => tokensFuzzyMatch(brand, ct)) ||
      candJoined.includes(brand) ||
      compactCand.includes(brand);
    if (!brandOk) return 0;

    const isMandatoryNum = (t) => {
      if (!/[0-9]/.test(t) || /^(1|2|3|4|5)g$/i.test(t)) return false;
      if (isOptionalVolumeOrWeightToken(t)) return false;
      if (/^spf\\d+$/i.test(t)) return false;
      if (/^[0-9]{1,2}$/.test(t) && !isSignificantModelNumber(t)) return false;
      return true;
    };
    const modelTokens = srcTokens.filter(isMandatoryNum);
    const candModelTokens = candTokens.filter(isMandatoryNum);
    for (const model of modelTokens) {
      const compactModel = model.replace(/-/g, '');
      const ok = /^[0-9]{1,2}$/.test(model)
        ? candTokens.indexOf(model) !== -1
        : (candTokens.indexOf(model) !== -1 || compactCand.includes(compactModel));
      if (!ok) {
        return 0;
      }
    }
    for (const model of candModelTokens) {
      if (isSignificantModelNumber(model) && srcTokens.indexOf(model) === -1) {
        return 0;
      }
    }

    for (const t of candTokens) {
      if (DISTINCT_LINE_OR_TIER_WORDS.has(t) && !srcFoldedSet.has(foldDoubleLetters(t)) && !srcJoined.includes(t)) {
        return 0;
      }
    }
    for (const t of srcTokens) {
      if (DISTINCT_LINE_OR_TIER_WORDS.has(t) && !candFoldedSet.has(foldDoubleLetters(t)) && !candJoined.includes(t)) {
        return 0;
      }
    }

    const allSpecificSrc = srcTokens
      .slice(1)
      .filter((t) => !GENERIC_CATEGORY_WORDS.has(t) && !isOptionalVolumeOrWeightToken(t) && !/^spf\\d+$/i.test(t) && (t.length >= 3 || isSignificantModelNumber(t) || (/[0-9]/.test(t) && t.length >= 2)));
    if (allSpecificSrc.length === 0) return 0;

    let specificSrcHits = 0;
    for (const sm of allSpecificSrc) {
      const compactSm = sm.replace(/-/g, '');
      if (
        candTokens.some((ct) => tokensFuzzyMatch(sm, ct)) ||
        candJoined.includes(sm) ||
        (compactSm.length >= 3 && compactCand.includes(compactSm))
      ) {
        specificSrcHits += 1;
      }
    }

    const requiredSpecificHits =
      allSpecificSrc.length <= 2
        ? allSpecificSrc.length
        : Math.max(2, Math.ceil(allSpecificSrc.length * 0.68));
    if (specificSrcHits < requiredSpecificHits) return 0;

    const allSpecificMatched = allSpecificSrc.length >= 3 && specificSrcHits === allSpecificSrc.length;
    const candSpecific = candTokens
      .slice(1, 12)
      .filter((t) => !GENERIC_CATEGORY_WORDS.has(t) && !isOptionalVolumeOrWeightToken(t) && !/^spf\\d+$/i.test(t) && t.length >= 3);
    if (candSpecific.length >= 3) {
      let candSpecificHits = 0;
      for (const ct of candSpecific) {
        const compactCt = ct.replace(/-/g, '');
        if (
          srcTokens.some((st) => tokensFuzzyMatch(ct, st)) ||
          srcJoined.includes(ct) ||
          (compactCt.length >= 3 && compactSrc.includes(compactCt))
        ) {
          candSpecificHits += 1;
        }
      }
      const minCandRatio = allSpecificMatched ? 0.35 : 0.48;
      if (candSpecificHits / candSpecific.length < minCandRatio) return 0;
    }

    const coreSrcTokens = srcTokens.filter((t) => !isOptionalVolumeOrWeightToken(t));
    let matchedSrc = 0;
    for (const t of coreSrcTokens) {
      if (candTokens.some((ct) => tokensFuzzyMatch(t, ct)) || candJoined.includes(t)) matchedSrc += 1;
    }
    if (matchedSrc < 2) return 0;

    let score = 0.65 * (specificSrcHits / Math.max(1, allSpecificSrc.length)) +
      0.35 * (matchedSrc / Math.max(1, coreSrcTokens.length));
    if (srcAttrs.quantity && candAttrs.quantity && srcAttrs.quantity === candAttrs.quantity) score = Math.min(1, score + 0.06);
    if (srcAttrs.spf && candAttrs.spf && srcAttrs.spf === candAttrs.spf) score = Math.min(1, score + 0.04);
    return Math.min(1, score);
  }

  const VISUAL_SEARCH_APP_URL = '__NETCHEAPEST_APP_ORIGIN__/';

  function buildVisualSearchUrls(product, cleanTitle, referencePrice, currentSiteName) {
    const img = product && product.image ? String(product.image).trim() : '';
    const params = [];
    if (img && /^https?:\\/\\//i.test(img)) params.push('img=' + encodeURIComponent(img));
    if (cleanTitle) params.push('title=' + encodeURIComponent(cleanTitle));
    if (product && product.brand) {
      params.push('brand=' + encodeURIComponent(String(product.brand).trim()));
    }
    if (referencePrice > 0) params.push('price=' + encodeURIComponent(String(referencePrice)));
    if (currentSiteName && currentSiteName !== 'Search') {
      params.push('site=' + encodeURIComponent(currentSiteName));
    }
    params.push('auto=1');
    const pictureSearchUrl =
      VISUAL_SEARCH_APP_URL + (params.length ? '?' + params.join('&') : '') + '#visual-search';
    const googleLensUrl =
      img && /^https?:\\/\\//i.test(img)
        ? 'https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(img)
        : '';
    return { pictureSearchUrl: pictureSearchUrl, googleLensUrl: googleLensUrl };
  }

  function selectTargetStores(cleanTitle, currentSiteId) {
    const normTitle = normalizeBrandAndAccents(cleanTitle);
    const isElectronics = /phone|iphone|galaxy|pixel|oneplus|laptop|macbook|tv|television|headphone|earphone|earbud|speaker|smartwatch|charger|power\\s*bank|camera|monitor|tablet|router|keyboard|mouse|ssd|fridge|refrigerator|microwave|washing|airpods|sony|bose|jbl|boat|samsung|apple|lg|asus|dell|hp|lenovo/i.test(normTitle);
    const isBeauty = /mascara|lipstick|serum|cream|lotion|sunscreen|cleanser|perfume|shampoo|conditioner|moisturizer|eyeliner|kajal|foundation|concealer|blush|primer|toner|facewash|face\\s*wash|skincare|makeup|bodylovin|loreal|maybelline|lakme|nykaa|mamaearth|cetaphil|minimalist|plum|nivea|ponds|garnier|mac|clinique|neutrogena/i.test(normTitle);
    const isFashion = /jeans|shirt|shoe|sneaker|kurta|dress|saree|lehenga|ethnic|anarkali|palazzo|gown|top|skirt|jacket|nike|levi|adidas|campus|puma|skechers|aurelia|biba|t-shirt|hoodie|sandal|boot|footwear|watch|bag|backpack|clutch|purse|handbag/i.test(normTitle);

    const list = isBeauty
      ? ['amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'tirabeauty', 'tatacliq']
      : isElectronics
        ? ['amazon', 'flipkart', 'croma', 'reliancedigital', 'tatacliq']
        : isFashion
          ? ['amazon', 'flipkart', 'myntra', 'ajio', 'tatacliq']
          : ['amazon', 'flipkart', 'myntra', 'ajio', 'tatacliq', 'croma'];

    if (currentSiteId && STORES[currentSiteId] && list.indexOf(currentSiteId) === -1) {
      list.unshift(currentSiteId);
    }
    return list;
  }

  function normalizeStoreKey(name) {
    const s = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (s.includes('amazon')) return 'amazon';
    if (s.includes('flipkart')) return 'flipkart';
    if (s.includes('myntra')) return 'myntra';
    if (s.includes('ajio')) return 'ajio';
    if (s.includes('nykaafashion')) return 'nykaafashion';
    if (s.includes('nykaa')) return 'nykaa';
    if (s.includes('tira')) return 'tirabeauty';
    if (s.includes('tatacliq')) return 'tatacliq';
    if (s.includes('croma')) return 'croma';
    if (s.includes('reliance')) return 'reliancedigital';
    return s;
  }

  function sanitizeHttpUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    return /^https?:\\/\\//i.test(trimmed) ? trimmed : '';
  }

  function buildPriceRelation(price, detectedPrice) {
    const diff = detectedPrice > 0 ? price - detectedPrice : 0;
    if (detectedPrice <= 0) {
      return { priceRelation: 'same', diffAmount: 0, relationLabel: 'Verified match' };
    }
    if (diff < 0) {
      return { priceRelation: 'lower', diffAmount: diff, relationLabel: 'Lower by ' + formatINR(Math.abs(diff)) };
    }
    if (diff === 0) {
      return { priceRelation: 'same', diffAmount: 0, relationLabel: 'Same price' };
    }
    return { priceRelation: 'higher', diffAmount: diff, relationLabel: 'Higher by +' + formatINR(diff) };
  }

  /**
   * Builds a strictly factual & transparent comparison (v1.6.0):
   *  - Merges live AI + Google Search web matches (Zepto, Blinkit, Flipkart, Amazon.in, official brand stores, etc.)
   *    with direct HTML store checks.
   *  - NEVER invents estimated prices.
   *  - Includes the current product + ALL verified exact-match offers from other stores
   *    (whether lower, same price, or higher price!), each clearly labeled.
   */
  function compareProductPrices(product, liveOverrides, webMeta) {
    if (!product || !product.title) return null;
    const cleanTitle = product.title.trim();
    const overrides = liveOverrides || {};
    const meta = webMeta || {};
    const currentSiteId = product.siteId || 'search';
    const currentSiteName =
      product.siteName || (STORES[currentSiteId] ? STORES[currentSiteId].name : 'Current Site');
    const currentSiteKey = normalizeStoreKey(currentSiteName);
    const detectedPrice = Number(product.currentPrice || product.price) || 0;

    const verifiedOffers = [];
    const seenStorePriceKeys = new Set();

    if (currentSiteId !== 'search' && detectedPrice > 0) {
      verifiedOffers.push({
        storeId: currentSiteId,
        storeName: currentSiteName,
        matchedTitle: cleanTitle,
        price: detectedPrice,
        shippingCost: 0,
        deliveryTime: 'Current page',
        url: product.url || '',
        source: 'current',
        matchScore: 1,
        note: 'Opened product page',
        priceRelation: 'current',
        diffAmount: 0,
        relationLabel: 'Current page'
      });
      seenStorePriceKeys.add(currentSiteKey + ':' + detectedPrice);
    }

    const identifiedQuery =
      meta.identifiedProduct && typeof meta.identifiedProduct.searchQueryUsed === 'string'
        ? meta.identifiedProduct.searchQueryUsed.trim()
        : '';
    const identifiedName =
      meta.identifiedProduct && typeof meta.identifiedProduct.name === 'string'
        ? meta.identifiedProduct.name.trim()
        : '';
    const identifiedBrand =
      meta.identifiedProduct && typeof meta.identifiedProduct.brand === 'string'
        ? meta.identifiedProduct.brand.trim()
        : (product.brand || '');
    const bestVisualTitle = (identifiedQuery && hasSpecificModelIdentifier(identifiedQuery, identifiedBrand))
      ? identifiedQuery
      : (identifiedName && hasSpecificModelIdentifier(identifiedName, identifiedBrand) ? identifiedName : '');
    const pageHasSpecific = hasSpecificModelIdentifier(cleanTitle, product.brand || identifiedBrand);
    const effectiveMatchTitle = pageHasSpecific
      ? cleanTitle
      : bestVisualTitle;
    const needsVisualMatch = !effectiveMatchTitle;

    // 1. Add verified live AI + Google Search matches (covers Zepto, Blinkit, Flipkart, official brand sites, etc.)
    const webMatches = Array.isArray(meta.matches) ? meta.matches : [];
    webMatches.forEach((m) => {
      const storeName = String(m && m.storeName ? m.storeName : '').trim();
      const price = Math.round(Number(m && m.priceINR) || 0);
      const safeUrl = sanitizeHttpUrl(m && m.url);
      if (!storeName || price < 50 || !safeUrl) return;

      // Reject wildly out-of-range prices that usually indicate a different tier/model
      if (detectedPrice > 300 && (price < detectedPrice * 0.35 || price > detectedPrice * 1.90)) {
        return;
      }

      const storeKey = normalizeStoreKey(storeName);
      // ALWAYS skip duplicate listings from the SAME store the user is already viewing
      if (
        currentSiteId !== 'search' &&
        currentSiteKey &&
        (storeKey.includes(currentSiteKey) || currentSiteKey.includes(storeKey))
      ) {
        return;
      }

      const matchedTitle = String(m.productTitle || '').trim();
      const wasClipVerified = typeof m.clipSimilarity === 'number' && m.clipSimilarity >= 0.87;
      // Verify the remote match against our strict exact-model matcher when not already strictly CLIP-verified
      if (!wasClipVerified) {
        if (effectiveMatchTitle && matchedTitle) {
          let verifiedScore = scoreProductMatch(effectiveMatchTitle, matchedTitle);
          if (verifiedScore < 0.58 && bestVisualTitle && bestVisualTitle !== effectiveMatchTitle) {
            verifiedScore = Math.max(verifiedScore, scoreProductMatch(bestVisualTitle, matchedTitle));
          }
          if (verifiedScore < 0.58) {
            return;
          }
        } else if (needsVisualMatch) {
          // Without a specific model title from page OR strict CLIP visual verification, never trust a generic text fallback
          return;
        }
      }

      const dedupeKey = storeKey + ':' + price;
      if (seenStorePriceKeys.has(dedupeKey)) return;
      seenStorePriceKeys.add(dedupeKey);

      const rel = buildPriceRelation(price, detectedPrice);
      verifiedOffers.push({
        storeId: storeKey,
        storeName: storeName,
        matchedTitle: matchedTitle || effectiveMatchTitle || cleanTitle,
        price: price,
        shippingCost: 0,
        deliveryTime: 'Live web match',
        url: safeUrl,
        source: 'live',
        matchScore: m.matchConfidence === 'very_similar' ? 0.85 : 1,
        note: String(m.visualMatchNote || 'Verified via live web & visual search'),
        priceRelation: rel.priceRelation,
        diffAmount: rel.diffAmount,
        relationLabel: rel.relationLabel
      });
    });

    // 2. Add direct HTML-scraped exact matches from overrides
    const checkedStatuses = [];
    Object.keys(overrides).forEach((storeId) => {
      if (storeId === currentSiteId) return;
      const offer = overrides[storeId];
      const def = STORES[storeId];
      if (!def || !offer) return;

      if (offer.price > 0 && offer.url && offer.exactMatch) {
        const storeKey = normalizeStoreKey(def.name);
        const dedupeKey = storeKey + ':' + offer.price;
        if (seenStorePriceKeys.has(dedupeKey)) return;
        seenStorePriceKeys.add(dedupeKey);

        const rel = buildPriceRelation(offer.price, detectedPrice);
        verifiedOffers.push({
          storeId: storeId,
          storeName: def.name,
          matchedTitle: offer.matchedTitle || cleanTitle,
          price: offer.price,
          shippingCost: 0,
          deliveryTime: 'Direct product page',
          url: offer.url,
          source: 'live',
          matchScore: offer.matchScore || 1,
          note: 'Verified exact match',
          priceRelation: rel.priceRelation,
          diffAmount: rel.diffAmount,
          relationLabel: rel.relationLabel
        });
      } else {
        checkedStatuses.push({
          storeId: storeId,
          storeName: def.name,
          reason: offer.note || 'No exact text match found'
        });
      }
    });

    verifiedOffers.sort((a, b) => a.price - b.price);

    // Keep the best (cheapest) single listing per store so the comparison list stays clean and scannable
    const dedupedByStore = [];
    const seenFinalStores = new Set();
    for (const offer of verifiedOffers) {
      const sk = normalizeStoreKey(offer.storeName);
      if (offer.source === 'current') {
        if (!seenFinalStores.has(sk)) {
          seenFinalStores.add(sk);
          dedupedByStore.push(offer);
        }
        continue;
      }
      if (seenFinalStores.has(sk)) continue;
      seenFinalStores.add(sk);
      dedupedByStore.push(offer);
    }
    dedupedByStore.sort((a, b) => a.price - b.price);

    const cheaperOtherOffers = dedupedByStore.filter(
      (s) => s.source === 'live' && (detectedPrice === 0 || s.price < detectedPrice)
    );
    const sameOrHigherOtherOffers = dedupedByStore.filter(
      (s) => s.source === 'live' && detectedPrice > 0 && s.price >= detectedPrice
    );

    const hasCheaperElsewhere = cheaperOtherOffers.length > 0;
    const bestDeal = hasCheaperElsewhere
      ? cheaperOtherOffers[0]
      : (dedupedByStore[0] || null);

    const lowestPrice = bestDeal ? bestDeal.price : detectedPrice;
    const lowestStore = bestDeal ? bestDeal.storeName : currentSiteName;
    const lowestStoreId = bestDeal ? bestDeal.storeId : currentSiteId;
    const lowestStoreUrl = bestDeal ? bestDeal.url : (product.url || '');
    const highestPrice = dedupedByStore.length
      ? dedupedByStore[dedupedByStore.length - 1].price
      : lowestPrice;

    // Annotate EVERY store in the sorted list with clear vs-current AND vs-cheapest difference labels
    // e.g. Amazon ₹100 (Current), Flipkart ₹99 -> "Cheapest · Save ₹1", Myntra ₹120 -> "+₹20 extra" (+₹21 vs cheapest)
    for (const offer of dedupedByStore) {
      const diffVsLowest = lowestPrice > 0 ? offer.price - lowestPrice : 0;
      const diffVsCurrent = detectedPrice > 0 ? offer.price - detectedPrice : 0;
      offer.diffVsLowest = diffVsLowest;
      offer.extraVsCheapestLabel = '';

      if (offer.source === 'current') {
        if (diffVsLowest === 0) {
          offer.priceRelation = 'current';
          offer.relationLabel = dedupedByStore.length > 1 ? 'Current · Cheapest' : 'Current page';
        } else {
          offer.priceRelation = 'current';
          offer.relationLabel = 'Current page';
          offer.extraVsCheapestLabel = '+' + formatINR(diffVsLowest) + ' extra vs cheapest';
        }
      } else if (detectedPrice > 0) {
        if (diffVsCurrent < 0) {
          offer.priceRelation = 'lower';
          offer.relationLabel = diffVsLowest === 0
            ? 'Cheapest · Save ' + formatINR(Math.abs(diffVsCurrent))
            : 'Save ' + formatINR(Math.abs(diffVsCurrent));
          if (diffVsLowest > 0) {
            offer.extraVsCheapestLabel = '+' + formatINR(diffVsLowest) + ' vs cheapest';
          }
        } else if (diffVsCurrent === 0) {
          offer.priceRelation = 'same';
          offer.relationLabel = 'Same price';
          if (diffVsLowest > 0) {
            offer.extraVsCheapestLabel = '+' + formatINR(diffVsLowest) + ' vs cheapest';
          }
        } else {
          offer.priceRelation = 'higher';
          offer.relationLabel = '+' + formatINR(diffVsCurrent) + ' extra';
          if (diffVsLowest > diffVsCurrent) {
            offer.extraVsCheapestLabel = '+' + formatINR(diffVsLowest) + ' vs cheapest';
          }
        }
      } else {
        offer.priceRelation = diffVsLowest === 0 ? 'lower' : 'higher';
        offer.relationLabel = diffVsLowest === 0 ? 'Cheapest' : '+' + formatINR(diffVsLowest) + ' extra';
      }
    }

    // Replace verifiedOffers reference with dedupedByStore
    verifiedOffers.length = 0;
    for (const item of dedupedByStore) verifiedOffers.push(item);

    const referencePrice = detectedPrice > 0 ? detectedPrice : lowestPrice;
    const potentialSavings = hasCheaperElsewhere ? Math.max(0, referencePrice - lowestPrice) : 0;
    const savingsPercent =
      hasCheaperElsewhere && referencePrice > 0
        ? Math.round((potentialSavings / referencePrice) * 100)
        : 0;

    const isCurrentBest = !hasCheaperElsewhere;
    const visualUrls = buildVisualSearchUrls(product, cleanTitle, referencePrice, currentSiteName);

    // Use ONLY genuine recorded price history from the backend (zero fabricated price history!)
    const history = Array.isArray(meta.history)
      ? meta.history.filter((h) => h && Number(h.price) > 0)
      : [];

    const directLiveCheckedCount = Object.keys(overrides).filter((k) => {
      const o = overrides[k];
      return o && (o.exactMatch || o.checkedOk);
    }).length;
    const liveCount = verifiedOffers.filter((s) => s.source === 'live').length;

    const checkedStores = [];
    const failedStores = [];
    const unverifiedOffers = Array.isArray(meta.unverifiedOffers) ? meta.unverifiedOffers.slice() : [];
    const unavailableStores = Array.isArray(meta.unavailableStores) ? meta.unavailableStores.slice() : [];
    const seenChecked = new Set();
    const seenFailed = new Set();
    for (const s of verifiedOffers) {
      if (!seenChecked.has(s.storeName)) {
        seenChecked.add(s.storeName);
        checkedStores.push(s.storeName);
      }
    }
    Object.keys(overrides).forEach((storeId) => {
      const o = overrides[storeId];
      const def = STORES[storeId];
      if (!def || !o) return;
      if (o.exactMatch || o.checkedOk) {
        if (!seenChecked.has(def.name)) {
          seenChecked.add(def.name);
          checkedStores.push(def.name);
        }
      } else if (!seenChecked.has(def.name) && !seenFailed.has(def.name)) {
        seenFailed.add(def.name);
        failedStores.push({ storeId: storeId, storeName: def.name, status: o.status || 'blocked', reason: o.note || 'Could not access store' });
      }
      if (o.unavailableOffer) {
        unavailableStores.push(o.unavailableOffer);
      }
    });
    if (Array.isArray(meta.checkedStores)) {
      meta.checkedStores.forEach((name) => {
        if (name && !seenChecked.has(name)) {
          seenChecked.add(name);
          checkedStores.push(name);
        }
      });
    }
    if (Array.isArray(meta.failedStores)) {
      meta.failedStores.forEach((f) => {
        if (f && f.storeName && !seenChecked.has(f.storeName) && !seenFailed.has(f.storeName)) {
          seenFailed.add(f.storeName);
          failedStores.push(f);
        }
      });
    }

    const partialCoverage = failedStores.length > 0;
    const canonicalId = buildCanonicalId(cleanTitle, product.brand || identifiedBrand);

    const historyPrices = history.map((h) => h.price);
    return {
      canonicalId: canonicalId,
      product: {
        title: cleanTitle,
        brand: product.brand || identifiedBrand || '',
        currentPrice: referencePrice,
        siteId: currentSiteId,
        siteName: currentSiteName,
        image: product.image || '',
        url: product.url || lowestStoreUrl
      },
      stores: verifiedOffers,
      unverifiedOffers: unverifiedOffers,
      unavailableStores: unavailableStores,
      checkedStores: checkedStores,
      failedStores: failedStores,
      partialCoverage: partialCoverage,
      cheaperOffers: cheaperOtherOffers,
      sameOrHigherCount: sameOrHigherOtherOffers.length,
      checkedStatuses: checkedStatuses,
      lowestPrice: lowestPrice,
      lowestStore: lowestStore,
      lowestStoreId: lowestStoreId,
      lowestStoreUrl: lowestStoreUrl,
      matchedDealTitle: bestDeal ? bestDeal.matchedTitle : cleanTitle,
      highestPrice: highestPrice,
      potentialSavings: potentialSavings,
      savingsPercent: savingsPercent,
      isCurrentBest: isCurrentBest,
      hasCheaperElsewhere: hasCheaperElsewhere,
      liveCount: liveCount,
      directStoresChecked: directLiveCheckedCount,
      webSearchSuccess: Boolean(meta.success) || liveCount > 0 || directLiveCheckedCount > 0,
      webSearchRateLimited: Boolean(meta.rateLimited),
      webSearchError: meta.error || '',
      needsVisualMatch: needsVisualMatch,
      identifiedModelName: effectiveMatchTitle && effectiveMatchTitle !== cleanTitle ? effectiveMatchTitle : '',
      pictureSearchUrl: visualUrls.pictureSearchUrl,
      googleLensUrl: visualUrls.googleLensUrl,
      verifiedAt: new Date().toISOString(),
      history: history,
      allTimeLow: historyPrices.length ? Math.min.apply(null, historyPrices.concat([lowestPrice])) : lowestPrice,
      allTimeHigh: historyPrices.length ? Math.max.apply(null, historyPrices.concat([highestPrice])) : highestPrice
    };
  }

  function searchCatalog(query) {
    if (!query || !query.trim()) return [];
    const comp = compareProductPrices({ title: query.trim() });
    return comp ? [comp] : [];
  }

  root.NetCheapestEngine = {
    STORES: STORES,
    parseINRPrice: parseINRPrice,
    formatINR: formatINR,
    extractCoreTitle: extractCoreTitle,
    tokenizeTitle: tokenizeTitle,
    getSpecificModelTokens: getSpecificModelTokens,
    hasSpecificModelIdentifier: hasSpecificModelIdentifier,
    hasConflictingColor: hasConflictingColor,
    buildCanonicalId: buildCanonicalId,
    buildNormalizedSearchQueries: buildNormalizedSearchQueries,
    normalizeStoreKey: normalizeStoreKey,
    scoreProductMatch: scoreProductMatch,
    selectTargetStores: selectTargetStores,
    compareProductPrices: compareProductPrices,
    searchCatalog: searchCatalog
  };
})(typeof self !== 'undefined' ? self : window);
`;

const BACKGROUND_JS = `/**
 * NetCheapest India Background Service Worker (v2.7.0)
 *  - Parses individual search result cards across Amazon.in, Flipkart, Myntra, Ajio, Tira Beauty, Nykaa, Tata CLiQ, Croma & Reliance Digital.
 *  - Syncs with canonical cross-retailer backend (/api/canonical-compare) keyed by canonical product ID so Amazon/Myntra/Flipkart return identical verified offers.
 *  - Enforces strict quantity/SPF/storage/color + CLIP visual guards and never fabricates or copies prices.
 */

importScripts('utils/detector.js', 'utils/comparisonEngine.js');

console.log('[NetCheapest][Background] Service worker v2.7.0 booted.');

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['priceTrackers', 'settings'], (res) => {
    if (!res.priceTrackers) chrome.storage.local.set({ priceTrackers: [] });
    if (!res.settings) {
      chrome.storage.local.set({
        settings: {
          autoShowBadge: true,
          notifyPriceDrop: true,
          currency: 'INR'
        }
      });
    }
  });
  chrome.alarms.create('checkPriceWatchList', { periodInMinutes: 30 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'checkPriceWatchList') {
    checkTrackedPrices();
  }
});

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : ' ';
    })
    .replace(/&#(\\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : ' ';
    })
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim();
}

/**
 * Flipkart fashion/footwear/clothing cards often place the Brand name (e.g. CAMPUS, NIKE, ALLEN SOLLY)
 * in a separate div outside <a title="...">, while keeping the full brand prefix inside the /p/itm URL slug.
 * If the title is missing the leading brand tokens present right before title's first word in the URL slug,
 * prepend them so cross-store brand matching works for every Flipkart fashion & footwear listing.
 */
function enrichFlipkartTitleWithSlugBrand(title, urlPath) {
  if (!title || !urlPath) return title || '';
  const slugMatch = String(urlPath).match(/^(?:https?:\\/\\/[^/]+)?\\/([^/?#]+)\\/p\\/itm/i);
  if (!slugMatch) return title;
  const slugWords = slugMatch[1].toLowerCase().split('-').filter((w) => w.length >= 2);
  const titleWords = title.toLowerCase().replace(/[^a-z0-9\\s]/g, ' ').trim().split(/\\s+/).filter(Boolean);
  if (!slugWords.length || !titleWords.length) return title;
  const firstTitleWord = titleWords[0];
  const idx = slugWords.indexOf(firstTitleWord);
  if (idx > 0 && idx <= 3) {
    const leadingBrandWords = slugWords.slice(0, idx).filter((w) => !titleWords.includes(w));
    if (leadingBrandWords.length > 0) {
      return leadingBrandWords.join(' ').toUpperCase() + ' ' + title;
    }
  }
  return title;
}

function normalizeCandidateImageUrl(rawUrl) {
  const s = decodeHtmlEntities(String(rawUrl || '')).trim();
  if (!s) return '';
  if (s.startsWith('//')) return 'https:' + s;
  return /^https?:\\/\\//i.test(s) ? s : '';
}

/**
 * Extracts individual { title, url, price, imageUrl } product cards from Amazon.in search HTML.
 */
function parseAmazonCards(html) {
  const cards = [];
  const seenAsins = new Set();
  const parts = html.split(/data-component-type="s-search-result"/i);
  for (let i = 1; i < parts.length && i <= 22; i++) {
    const prevTail = parts[i - 1] ? parts[i - 1].slice(-320) : '';
    if (/AdHolder/i.test(prevTail)) continue;

    const chunk = parts[i].slice(0, 12000);
    if (/>\\s*Sponsored\\s*</i.test(chunk.slice(0, 4500)) || /\\/sspa\\/click/i.test(chunk.slice(0, 4500))) {
      continue;
    }

    const asinAttr = prevTail.match(/data-asin="([A-Z0-9]{10})"/i);
    const dpMatch = chunk.slice(0, 6000).match(/href="([^"]*?\\/dp\\/([A-Z0-9]{10})[^"]*)"/i);
    const asin = (asinAttr && asinAttr[1]) || (dpMatch && dpMatch[2]) || '';
    if (!asin || seenAsins.has(asin)) continue;
    seenAsins.add(asin);
    const cleanUrl = 'https://www.amazon.in/dp/' + asin;

    const h2Matches = [];
    const h2Regex = /<h2[^>]*>([\\s\\S]*?)<\\/h2>/gi;
    let h2m;
    while ((h2m = h2Regex.exec(chunk.slice(0, 8000))) !== null && h2Matches.length < 3) {
      const cleaned = decodeHtmlEntities(h2m[1]);
      if (cleaned && cleaned.length >= 2) h2Matches.push(cleaned);
    }

    let title = h2Matches.join(' ').trim();
    if (title.length < 8) {
      const imgAlt = chunk.slice(0, 6000).match(/class="[^"]*s-image[^"]*"[^>]*alt="([^"]{8,220})"/i) ||
        chunk.slice(0, 6000).match(/alt="([^"]{8,220})"[^>]*class="[^"]*s-image[^"]*"/i) ||
        chunk.slice(0, 6000).match(/aria-label="([^"]{10,200})"/i);
      if (imgAlt) title = decodeHtmlEntities(imgAlt[1]);
    }

    const imgMatch =
      chunk.slice(0, 6000).match(/class="[^"]*s-image[^"]*"[^>]*src="(https:\\/\\/m\\.media-amazon\\.com\\/images\\/I\\/[^"]+)"/i) ||
      chunk.slice(0, 6000).match(/src="(https:\\/\\/m\\.media-amazon\\.com\\/images\\/I\\/[^"]+)"/i);
    const imageUrl = normalizeCandidateImageUrl(imgMatch ? imgMatch[1] : '');

    const priceZone = chunk
      .replace(/<span[^>]*class="[^"]*a-text-price[^"]*"[^>]*>[\\s\\S]*?<\\/span>\\s*<\\/span>/gi, ' ')
      .replace(/<span[^>]*data-a-strike="true"[^>]*>[\\s\\S]*?<\\/span>/gi, ' ');
    const priceMatch =
      priceZone.match(/<span[^>]*class="[^"]*a-price-whole[^"]*"[^>]*>([0-9,]+)/i) ||
      priceZone.match(/<span[^>]*class="a-price"(?![^>]*a-text-price)[^>]*>[\\s\\S]{0,180}?<span[^>]*class="a-offscreen"[^>]*>[^0-9]*([0-9,]+)/i);
    const price = priceMatch ? self.NetCheapestEngine.parseINRPrice(priceMatch[1]) : 0;
    const outOfStock = /currently unavailable|temporarily out of stock|out of stock/i.test(chunk.slice(0, 8000));

    if (title) {
      cards.push({ title, url: cleanUrl, price: outOfStock ? 0 : price, imageUrl, inStock: !outOfStock });
    }
  }
  return cards;
}

/**
 * Extracts individual { title, url, price, imageUrl } product cards from Flipkart search HTML.
 */
function parseFlipkartCards(html) {
  const cards = [];
  const seenUrls = new Set();

  const dataIdBlocks = html.split('data-id="');
  for (let i = 1; i < dataIdBlocks.length && cards.length < 45; i++) {
    const chunk = dataIdBlocks[i].slice(0, 7200);
    const linkM = chunk.match(/href="(\\/[^"?]+\\/p\\/itm[a-zA-Z0-9]+[^"]*)"/i);
    if (!linkM) continue;
    const cleanUrl = 'https://www.flipkart.com' + decodeHtmlEntities(linkM[1]).split('&')[0];
    if (seenUrls.has(cleanUrl)) continue;

    const titleM =
      chunk.match(/title="([^"]{8,220})"/i) ||
      chunk.match(/alt="([^"]{8,220})"/i) ||
      chunk.match(/<div[^>]*class="[^"]*(?:KzDlHZ|wjcEIp|_4rR01T)[^"]*"[^>]*>([^<]{6,220})</i);
    const rawTitle = titleM ? decodeHtmlEntities(titleM[1]) : '';
    const title = enrichFlipkartTitleWithSlugBrand(rawTitle, cleanUrl);

    const imgM =
      chunk.match(/<img[^>]+src="(https:\\/\\/rukminim[0-9]\\.flixcart\\.com\\/image\\/[^"]+)"/i) ||
      chunk.match(/src="(https:\\/\\/[^"]+\\.(?:jpeg|jpg|webp|png)[^"]*)"/i);
    const imageUrl = normalizeCandidateImageUrl(imgM ? imgM[1] : '');

    const priceM =
      chunk.match(/<div[^>]*class="[^"]*(?:Nx9bqj|_30jeq3|hZ3P6w)[^"]*"[^>]*>[^0-9]*([0-9,]+)/i) ||
      chunk.match(/(?:₹|&#8377;)([0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]{2,6})/);
    const price = priceM ? self.NetCheapestEngine.parseINRPrice(priceM[1]) : 0;

    if (title && price > 0) {
      seenUrls.add(cleanUrl);
      cards.push({ title, url: cleanUrl, price, imageUrl });
    }
  }

  if (cards.length > 0) return cards;

  const regex = /href="(\\/[a-zA-Z0-9\\-]+\\/p\\/itm[a-zA-Z0-9]+[^"]*)"/gi;
  let m;
  while ((m = regex.exec(html)) !== null && cards.length < 16) {
    const cleanUrl = 'https://www.flipkart.com' + m[1].split('?')[0];
    if (seenUrls.has(cleanUrl)) continue;
    seenUrls.add(cleanUrl);

    const start = Math.max(0, m.index - 400);
    const end = Math.min(html.length, m.index + 3200);
    const chunk = html.slice(start, end);

    const titleMatch =
      chunk.match(/title="([^"]{8,180})"/i) ||
      chunk.match(/alt="([^"]{8,180})"/i) ||
      chunk.match(/<div[^>]*class="[^"]*(?:KzDlHZ|wjcEIp|_4rR01T)[^"]*"[^>]*>([^<]{6,180})</i);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]) : '';

    const imgMatch =
      chunk.match(/<img[^>]+src="(https:\\/\\/rukminim[0-9]\\.flixcart\\.com\\/image\\/[^"]+)"/i) ||
      chunk.match(/src="(https:\\/\\/[^"]+\\.(?:jpeg|jpg|webp|png)[^"]*)"/i);
    const imageUrl = normalizeCandidateImageUrl(imgMatch ? imgMatch[1] : '');

    const priceMatch =
      chunk.match(/<div[^>]*class="[^"]*(?:Nx9bqj|_30jeq3|hZ3P6w)[^"]*"[^>]*>[^0-9]*([0-9,]+)/i) ||
      chunk.match(/(?:₹|&#8377;)([0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]{3,6})/);
    const price = priceMatch ? self.NetCheapestEngine.parseINRPrice(priceMatch[1]) : 0;

    if (title && price > 0) {
      cards.push({ title, url: cleanUrl, price, imageUrl });
    }
  }
  return cards;
}

/**
 * Extracts individual product cards from Myntra SSR HTML (window.__myx JSON).
 * Strictly reads actual selling price (p.price) — NEVER MRP (p.mrp).
 */
function parseMyntraCards(html) {
  const cards = [];
  if (!html) return cards;
  const marker = 'window.__myx = ';
  const idx = html.indexOf(marker);
  if (idx !== -1) {
    const scriptEnd = html.indexOf('</script>', idx);
    if (scriptEnd !== -1) {
      let rawJson = html.slice(idx + marker.length, scriptEnd).trim();
      if (rawJson.endsWith(';')) rawJson = rawJson.slice(0, -1).trim();
      try {
        const parsed = JSON.parse(rawJson);
        const products = (parsed && parsed.searchData && parsed.searchData.results && parsed.searchData.results.products) || [];
        for (const p of products) {
          if (!p) continue;
          const brand = String(p.brand || '').trim();
          const name = String(p.productName || p.product || '').trim();
          const title = brand && name && !name.toLowerCase().includes(brand.toLowerCase().split(' ')[0])
            ? brand + ' ' + name
            : (name || brand);
          const sellingPrice = Math.round(Number(p.price) || 0);
          const landing = String(p.landingPageUrl || '').trim();
          const url = landing
            ? (landing.startsWith('http') ? landing : 'https://www.myntra.com/' + landing.replace(/^\\/+/, ''))
            : (p.productId ? 'https://www.myntra.com/' + p.productId + '/buy' : '');
          const imageUrl = normalizeCandidateImageUrl(p.searchImage || (p.images && p.images[0] && p.images[0].src) || '');
          const inventoryList = Array.isArray(p.inventoryInfo) ? p.inventoryInfo : [];
          const inStock = inventoryList.length === 0 || inventoryList.some((inv) => inv && inv.available !== false && Number(inv.inventory || 0) > 0);
          if (title && url) {
            cards.push({ title: title, url: url, price: inStock ? sellingPrice : 0, imageUrl: imageUrl, inStock: inStock });
          }
        }
      } catch (e) {
        // Fallback to regex below if JSON is malformed
      }
    }
  }
  return cards;
}

async function fetchMyntraApiCards(cleanQuery) {
  const slugQuery = String(cleanQuery || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  try {
    const gwUrl = 'https://www.myntra.com/gateway/v2/search/' + encodeURIComponent(cleanQuery) + '?rows=15&o=0';
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(gwUrl, {
      credentials: 'include',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    clearTimeout(tid);
    if (res.ok) {
      const json = await res.json().catch(() => null);
      const products = (json && Array.isArray(json.products)) ? json.products : [];
      const cards = [];
      for (const p of products) {
        if (!p) continue;
        const brand = String(p.brand || '').trim();
        const name = String(p.productName || p.product || '').trim();
        const title = brand && name && !name.toLowerCase().includes(brand.toLowerCase().split(' ')[0])
          ? brand + ' ' + name
          : (name || brand);
        const sellingPrice = Math.round(Number(p.price) || 0);
        const landing = String(p.landingPageUrl || '').trim();
        const url = landing
          ? (landing.startsWith('http') ? landing : 'https://www.myntra.com/' + landing.replace(/^\\/+/, ''))
          : (p.productId ? 'https://www.myntra.com/' + p.productId + '/buy' : '');
        const imageUrl = normalizeCandidateImageUrl(p.searchImage || '');
        const inv = Array.isArray(p.inventoryInfo) ? p.inventoryInfo : [];
        const inStock = inv.length === 0 || inv.some((i) => i && i.available !== false && Number(i.inventory || 0) > 0);
        if (title && url) {
          cards.push({ title: title, url: url, price: inStock ? sellingPrice : 0, imageUrl: imageUrl, inStock: inStock });
        }
      }
      if (cards.length > 0) return { ok: true, cards: cards };
    }
  } catch (e) {
    // Fall back to SSR HTML page
  }

  if (!slugQuery) return { ok: false, cards: [] };
  const htmlRes = await fetchStoreHtmlWithFallback('https://www.myntra.com/' + slugQuery + '?rawQuery=' + encodeURIComponent(cleanQuery));
  if (!htmlRes.ok) return { ok: false, cards: [] };
  const cards = parseMyntraCards(htmlRes.html);
  return { ok: true, cards: cards };
}

async function fetchNykaaApiCards(cleanQuery) {
  try {
    const endpoint =
      'https://www.nykaa.com/gateway-api/products/list?search_str=' +
      encodeURIComponent(cleanQuery) +
      '&page_no=1&count=12&sort=popularity&device=desktop';
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(endpoint, {
      credentials: 'omit',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    clearTimeout(tid);
    if (!res.ok) return { ok: false, cards: [] };
    const data = await res.json().catch(() => null);
    const items =
      (data && data.response && Array.isArray(data.response.products) && data.response.products) ||
      (data && Array.isArray(data.products) && data.products) ||
      [];
    const cards = [];
    for (const item of items) {
      if (!item) continue;
      const title = String(item.name || item.title || '').trim();
      const sellingPrice = Math.round(Number(item.final_price || item.offer_price || item.price) || 0);
      const slug = String(item.slug || item.product_url || '').trim();
      const url = slug
        ? (slug.startsWith('http') ? slug : 'https://www.nykaa.com/' + slug.replace(/^\\/+/, ''))
        : '';
      const imageUrl = normalizeCandidateImageUrl(item.image_url || item.imageUrl || '');
      const inStock = item.in_stock !== false && item.out_of_stock !== true && item.is_backorder !== true;
      if (title && url) {
        cards.push({ title: title, url: url, price: inStock ? sellingPrice : 0, imageUrl: imageUrl, inStock: inStock });
      }
    }
    return { ok: true, cards: cards };
  } catch (e) {
    return { ok: false, cards: [] };
  }
}

/**
 * Extracts product cards from Croma / Tata CLiQ / Myntra / generic SSR HTML when available.
 */
function parseGenericStoreCards(storeId, html) {
  if (storeId === 'myntra') {
    const myntraCards = parseMyntraCards(html);
    if (myntraCards.length > 0) return myntraCards;
  }

  const cards = [];
  let urlRegex = null;
  let hostPrefix = '';

  if (storeId === 'croma') {
    urlRegex = /href="(\\/[^"]*?\\/p\\/[0-9]+[^"]*)"/gi;
    hostPrefix = 'https://www.croma.com';
  } else if (storeId === 'tatacliq') {
    urlRegex = /href="(\\/[^"]*?\\/p-mp[0-9]+[^"]*)"/gi;
    hostPrefix = 'https://www.tatacliq.com';
  } else if (storeId === 'myntra') {
    urlRegex = /href="(\\/[a-zA-Z0-9\\-]+\\/[0-9]+\\/buy[^"]*)"/gi;
    hostPrefix = 'https://www.myntra.com';
  } else {
    return cards;
  }

  let m;
  const seen = new Set();
  while ((m = urlRegex.exec(html)) !== null && cards.length < 12) {
    const cleanUrl = hostPrefix + m[1].split('?')[0];
    if (seen.has(cleanUrl)) continue;
    seen.add(cleanUrl);

    const chunk = html.slice(Math.max(0, m.index - 300), Math.min(html.length, m.index + 2400));
    const titleMatch =
      chunk.match(/title="([^"]{6,160})"/i) ||
      chunk.match(/alt="([^"]{6,160})"/i) ||
      chunk.match(/<h3[^>]*>([\\s\\S]*?)<\\/h3>/i);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]) : '';
    const imgMatch = chunk.match(/<img[^>]+src="(https?:\\/\\/[^"]+)"/i);
    const imageUrl = normalizeCandidateImageUrl(imgMatch ? imgMatch[1] : '');
    const priceMatch = chunk.match(/(?:₹|&#8377;|Rs\\.?\\s*)([0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]{3,6})/i);
    const price = priceMatch ? self.NetCheapestEngine.parseINRPrice(priceMatch[1]) : 0;

    if (title && price > 0) {
      cards.push({ title, url: cleanUrl, price, imageUrl, inStock: true });
    }
  }
  return cards;
}

async function fetchStoreHtmlWithFallback(endpoint) {
  for (const credMode of ['include', 'omit']) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(endpoint, {
        signal: controller.signal,
        credentials: credMode,
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        }
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const html = await res.text();
        const hasProductCards =
          /data-id="[A-Z0-9]{8,}"|s-search-result|\\/dp\\/[A-Z0-9]{10}|\\/p\\/itm|\\/p-mp[0-9]+/i.test(html);
        const isBotChallengePage =
          !hasProductCards &&
          html.length < 45000 &&
          /enter the characters you see below|robot check|make sure you'?re not a robot|verify you are human|validatecaptcha|type the characters you see in this image|are you a human/i.test(
            html
          );
        if (!isBotChallengePage) {
          return { ok: true, status: res.status, html: html };
        }
      }
      if (credMode === 'omit') {
        return { ok: false, status: res.status, html: '' };
      }
    } catch (e) {
      if (credMode === 'omit') {
        return { ok: false, status: 0, html: '', error: e };
      }
    }
  }
  return { ok: false, status: 0, html: '' };
}

async function fetchTataCliqApiCards(cleanQuery) {
  try {
    const apiUrl =
      'https://searchbff.tatacliq.com/products/mpl/search?searchText=' +
      encodeURIComponent(cleanQuery + ':relevance:inStockFlag:true') +
      '&isKeywordRedirect=false&isKeywordRedirectEnabled=true&channel=WEB&isMDE=true&isTextSearch=true&isFilter=false&qc=false&page=0&pageSize=10&typeID=all';
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(apiUrl, { signal: controller.signal, credentials: 'omit' });
    clearTimeout(timeoutId);
    if (!res.ok) return { ok: false, cards: [] };
    const json = await res.json().catch(() => null);
    const items = json && Array.isArray(json.searchresult) ? json.searchresult : [];
    const cards = [];
    for (const item of items) {
      const title = String((item && item.productname) || '').trim();
      const price = Math.round(Number(item && item.price && item.price.sellingPrice && item.price.sellingPrice.doubleValue) || 0);
      const webURL = String((item && item.webURL) || '').trim();
      const imageUrl = normalizeCandidateImageUrl((item && item.imageURL) || (item && item.galleryImagesList && item.galleryImagesList[0]) || '');
      if (title && price > 0 && webURL) {
        cards.push({
          title: title,
          price: price,
          url: webURL.startsWith('http') ? webURL : 'https://www.tatacliq.com' + webURL,
          imageUrl: imageUrl
        });
      }
    }
    return { ok: true, cards: cards };
  } catch (e) {
    return { ok: false, cards: [] };
  }
}

async function fetchAjioApiCards(cleanQuery) {
  try {
    const endpoint =
      'https://www.ajio.com/api/search?fields=SITE&currentPage=0&pageSize=12&format=json&query=' +
      encodeURIComponent(cleanQuery + ':relevance') +
      '&text=' +
      encodeURIComponent(cleanQuery) +
      '&platform=Desktop';
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(endpoint, {
      credentials: 'omit',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    clearTimeout(tid);
    if (!res.ok) return { ok: false, cards: [] };
    const data = await res.json().catch(() => null);
    const items = data && Array.isArray(data.products) ? data.products : [];
    const cards = [];
    for (const item of items) {
      const brandName = String(item && item.fnlColorVariantData && item.fnlColorVariantData.brandName || '').trim();
      const rawName = String(item && item.name || '').trim();
      const title = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase().split(' ')[0])
        ? brandName + ' ' + rawName
        : rawName;
      const price = Math.round(Number(item && item.price && item.price.value) || 0);
      const relUrl = String(item && item.url || '').trim();
      const imageUrl = normalizeCandidateImageUrl(
        (item && item.images && item.images[0] && item.images[0].url) ||
        (item && item.fnlColorVariantData && item.fnlColorVariantData.outfitPictureURL) || ''
      );
      if (title && price > 0 && relUrl) {
        cards.push({
          title: title,
          price: price,
          url: relUrl.startsWith('http') ? relUrl : 'https://www.ajio.com' + relUrl,
          imageUrl: imageUrl
        });
      }
    }
    return { ok: true, cards: cards };
  } catch (e) {
    return { ok: false, cards: [] };
  }
}

async function fetchTiraApiCards(cleanQuery) {
  try {
    const endpoint =
      'https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q=' +
      encodeURIComponent(cleanQuery) +
      '&page_size=10';
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(endpoint, {
      credentials: 'omit',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    clearTimeout(tid);
    if (!res.ok) return { ok: false, cards: [] };
    const data = await res.json().catch(() => null);
    const items = data && Array.isArray(data.items) ? data.items : [];
    const cards = [];
    for (const item of items) {
      const brandName = String(item && item.brand && item.brand.name || '').trim();
      const rawName = String(item && item.name || '').trim();
      const title = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase().split(' ')[0])
        ? brandName + ' ' + rawName
        : rawName;
      const price = Math.round(Number((item && item.price && item.price.effective && (item.price.effective.min || item.price.effective.max)) || 0));
      const slug = String(item && item.slug || '').trim();
      const imageUrl = normalizeCandidateImageUrl((item && item.medias && item.medias[0] && item.medias[0].url) || '');
      if (title && price > 0 && slug) {
        cards.push({
          title: title,
          price: price,
          url: 'https://www.tirabeauty.com/product/' + slug,
          imageUrl: imageUrl
        });
      }
    }
    return { ok: true, cards: cards };
  } catch (e) {
    return { ok: false, cards: [] };
  }
}

async function fetchCromaApiCards(cleanQuery) {
  try {
    const endpoint =
      'https://api.croma.com/searchservices/v1/search?currentPage=0&query=' +
      encodeURIComponent(cleanQuery + ':relevance') +
      '&fields=FULL&channel=WEB&channelCode=400049';
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(endpoint, {
      credentials: 'omit',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    clearTimeout(tid);
    if (!res.ok) return { ok: false, cards: [] };
    const data = await res.json().catch(() => null);
    const items = data && Array.isArray(data.products) ? data.products : [];
    const cards = [];
    for (const item of items) {
      const title = String(item && item.name || '').trim();
      const price = Math.round(Number(item && item.price && item.price.value) || 0);
      const relUrl = String(item && item.url || '').trim();
      const imageUrl = normalizeCandidateImageUrl((item && item.plpImage) || '');
      if (title && price > 0 && relUrl) {
        cards.push({
          title: title,
          price: price,
          url: relUrl.startsWith('http') ? relUrl : 'https://www.croma.com' + relUrl,
          imageUrl: imageUrl
        });
      }
    }
    return { ok: true, cards: cards };
  } catch (e) {
    return { ok: false, cards: [] };
  }
}

async function fetchRelianceDigitalApiCards(cleanQuery) {
  try {
    const endpoint =
      'https://www.reliancedigital.in/ext/raven-api/catalog/v1.0/products?q=' +
      encodeURIComponent(cleanQuery) +
      '&page_size=10';
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(endpoint, {
      credentials: 'omit',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    clearTimeout(tid);
    if (!res.ok) return { ok: false, cards: [] };
    const data = await res.json().catch(() => null);
    const items = data && Array.isArray(data.items) ? data.items : [];
    const cards = [];
    for (const item of items) {
      const brandName = String(item && item.brand && item.brand.name || '').trim();
      const rawName = String(item && item.name || '').trim();
      const title = brandName && !rawName.toLowerCase().includes(brandName.toLowerCase().split(' ')[0])
        ? brandName + ' ' + rawName
        : rawName;
      const price = Math.round(Number((item && item.price && item.price.effective && (item.price.effective.min || item.price.effective.max)) || 0));
      const slug = String(item && item.slug || '').trim();
      const imageUrl = normalizeCandidateImageUrl((item && item.medias && item.medias[0] && item.medias[0].url) || '');
      if (title && price > 0 && slug) {
        cards.push({
          title: title,
          price: price,
          url: 'https://www.reliancedigital.in/product/' + slug,
          imageUrl: imageUrl
        });
      }
    }
    return { ok: true, cards: cards };
  } catch (e) {
    return { ok: false, cards: [] };
  }
}

const VISUAL_VERIFY_API_ENDPOINTS = Array.from(new Set([
  '__NETCHEAPEST_APP_ORIGIN__/api/ml/verify-visual-match',
  'http://localhost:3000/api/ml/verify-visual-match'
]));

/**
 * Verifies candidate product cards visually against the opened product's photo
 * using NetCheapest's in-process Transformers.js CLIP ViT-B/32 + foreground RGB color engine.
 */
async function verifyCandidatesVisually(sourceImageUrl, candidates, mode) {
  const safeSrc = normalizeCandidateImageUrl(sourceImageUrl);
  const checkable = (Array.isArray(candidates) ? candidates : []).filter((c) => c && c.imageUrl);
  if (!safeSrc || checkable.length === 0) {
    return null;
  }

  const payload = {
    sourceImageUrl: safeSrc,
    mode: mode === 'strict' ? 'strict' : 'guard',
    candidates: checkable.slice(0, 6).map((c, idx) => ({
      id: String(idx),
      imageUrl: c.imageUrl,
      title: c.title || ''
    }))
  };

  for (const endpoint of VISUAL_VERIFY_API_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 14000);
      let res;
      try {
        res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'include',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } catch (credErr) {
        res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'omit',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }
      clearTimeout(tid);
      if (!res.ok) continue;
      const json = await res.json().catch(() => null);
      if (json && Array.isArray(json.results)) {
        return json;
      }
    } catch (err) {
      // Try next endpoint
    }
  }
  return null;
}

function pickBestMatchingCard(cards, sourceTitle, referencePrice, brandHint) {
  if (!self.NetCheapestEngine.hasSpecificModelIdentifier(sourceTitle, brandHint)) {
    return null;
  }

  const minPrice = referencePrice > 300 ? referencePrice * 0.35 : 40;
  const maxPrice = referencePrice > 300 ? referencePrice * 1.95 : 500000;

  let bestCandidate = null;
  for (const card of cards) {
    if (!card || card.inStock === false || !(card.price > 0)) continue;
    if (card.price < minPrice || card.price > maxPrice) continue;
    const score = self.NetCheapestEngine.scoreProductMatch(sourceTitle, card.title);
    if (score >= 0.60) {
      if (
        !bestCandidate ||
        score > bestCandidate.matchScore + 0.08 ||
        (Math.abs(score - bestCandidate.matchScore) <= 0.08 && card.price < bestCandidate.price)
      ) {
        bestCandidate = { ...card, matchScore: score };
      }
    }
  }
  return bestCandidate;
}

function pickUnavailableMatchingCard(cards, sourceTitle, brandHint) {
  if (!self.NetCheapestEngine.hasSpecificModelIdentifier(sourceTitle, brandHint)) {
    return null;
  }
  let best = null;
  for (const card of cards) {
    if (!card || (card.inStock !== false && card.price > 0)) continue;
    const score = self.NetCheapestEngine.scoreProductMatch(sourceTitle, card.title);
    if (score >= 0.65 && (!best || score > best.matchScore)) {
      best = { ...card, matchScore: score };
    }
  }
  return best;
}

function buildBrandCategoryFallbackQuery(sourceTitle, brandHint) {
  const allTokens = self.NetCheapestEngine.tokenizeTitle(sourceTitle);
  const specificTokens = self.NetCheapestEngine.getSpecificModelTokens(sourceTitle, brandHint);
  if (!allTokens.length) return { brandPhrase: '', categoryPhrase: '', fullQuery: '' };

  let brandWords = [];
  if (brandHint && typeof brandHint === 'string' && brandHint.trim().length >= 2) {
    brandWords = brandHint
      .normalize('NFD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .toLowerCase()
      .replace(/['’]s\\b/g, '')
      .replace(/\\b([a-z])['’]([a-z]{2,})\\b/g, '$1$2')
      .replace(/[^a-z0-9\\s]/g, ' ')
      .trim()
      .split(/\\s+/)
      .filter(Boolean)
      .slice(0, 3);
  } else {
    brandWords = [allTokens[0]];
    if (allTokens.length >= 3 && specificTokens.length >= 2 && allTokens[1] === specificTokens[0]) {
      brandWords.push(allTokens[1]);
    }
  }
  const brandPhrase = brandWords.join(' ');
  const lower = String(sourceTitle || '').toLowerCase();

  let categoryPhrase = '';
  if (/soft\\s+toy|plush|stuffed/i.test(lower)) {
    categoryPhrase = 'soft toy';
  } else if (/running\\s+shoe/i.test(lower)) {
    categoryPhrase = 'running shoes';
  } else if (/sneaker/i.test(lower)) {
    categoryPhrase = 'sneakers';
  } else if (/power\\s*bank/i.test(lower)) {
    categoryPhrase = 'power bank';
  } else if (/clutch/i.test(lower)) {
    categoryPhrase = 'clutch';
  } else if (/handbag|purse/i.test(lower)) {
    categoryPhrase = 'handbag';
  } else {
    const specificSet = new Set(specificTokens);
    const catTok = allTokens.slice(brandWords.length).find((t) => !specificSet.has(t));
    if (catTok) categoryPhrase = catTok;
  }

  return {
    brandPhrase: brandPhrase,
    categoryPhrase: categoryPhrase,
    fullQuery: categoryPhrase ? (brandPhrase + ' ' + categoryPhrase).trim() : brandPhrase
  };
}

/**
 * Visual-only exact matching for generic-titled fashion/bag/accessory products (no specific model code):
 * Scrapes same-brand candidate cards with thumbnails and ONLY accepts a match confirmed by
 * CLIP ViT-B/32 + foreground RGB color histogram verification (strict mode).
 */
async function fetchVisualOnlyStoreMatch(storeId, sourceTitle, referencePrice, brandHint, sourceImageUrl) {
  const def = self.NetCheapestEngine.STORES[storeId];
  const safeSrcImg = normalizeCandidateImageUrl(sourceImageUrl);
  if (!def || !safeSrcImg) {
    return { storeId, exactMatch: false, checkedOk: false, price: 0, url: null, note: 'Visual verification requires product image' };
  }
  if (storeId !== 'flipkart' && storeId !== 'amazon' && storeId !== 'ajio' && storeId !== 'tatacliq') {
    return { storeId, exactMatch: false, checkedOk: false, price: 0, url: null, note: 'Skipped visual-only store' };
  }

  const fallbackInfo = buildBrandCategoryFallbackQuery(sourceTitle, brandHint);
  const brandPhrase = fallbackInfo.brandPhrase;
  if (!brandPhrase) {
    return { storeId, exactMatch: false, checkedOk: false, price: 0, url: null, note: 'No brand detected for visual check' };
  }
  const brandToken = brandPhrase.split(/\\s+/)[0] || '';
  const query = fallbackInfo.fullQuery || brandPhrase;

  let cards = [];
  let checkedOk = false;
  if (storeId === 'tatacliq') {
    const apiRes = await fetchTataCliqApiCards(query);
    checkedOk = apiRes.ok;
    cards = apiRes.cards;
  } else if (storeId === 'ajio') {
    const apiRes = await fetchAjioApiCards(query);
    checkedOk = apiRes.ok;
    cards = apiRes.cards;
  } else {
    let endpoint = def.search(storeId === 'flipkart' && fallbackInfo.categoryPhrase ? fallbackInfo.categoryPhrase : query);
    if (storeId === 'flipkart' && brandPhrase) {
      endpoint += '&p%5B%5D=' + encodeURIComponent('facets.brand[]=' + brandPhrase);
    }
    const fetched = await fetchStoreHtmlWithFallback(endpoint);
    checkedOk = fetched.ok;
    if (fetched.ok) {
      cards = storeId === 'amazon' ? parseAmazonCards(fetched.html) : parseFlipkartCards(fetched.html);
    }
  }

  const minPrice = referencePrice > 300 ? referencePrice * 0.35 : 50;
  const maxPrice = referencePrice > 300 ? referencePrice * 1.90 : 500000;
  const eligible = cards.filter((c) => {
    if (!c || !c.imageUrl || c.price < minPrice || c.price > maxPrice) return false;
    const tLower = String(c.title || '').toLowerCase();
    return !brandToken || tLower.includes(brandToken);
  }).slice(0, 6);

  if (eligible.length === 0) {
    return { storeId, exactMatch: false, checkedOk: checkedOk, price: 0, url: null, note: 'No visually matching product found' };
  }

  const ver = await verifyCandidatesVisually(safeSrcImg, eligible, 'strict');
  if (!ver || !ver.verified || !Array.isArray(ver.results)) {
    return { storeId, exactMatch: false, checkedOk: checkedOk, price: 0, url: null, note: 'Visual verification unavailable' };
  }

  let best = null;
  for (let idx = 0; idx < eligible.length; idx++) {
    const vr = ver.results.find((r) => String(r.id) === String(idx));
    if (!vr || !vr.checked || !vr.visualMatch) continue;
    const cand = eligible[idx];
    if (!best || (vr.combinedScore || 0) > (best.combinedScore || 0)) {
      best = { ...cand, clipSimilarity: vr.clipSimilarity, colorSimilarity: vr.colorSimilarity, combinedScore: vr.combinedScore };
    }
  }

  if (best) {
    console.log('[NetCheapest][Background] CLIP+Color STRICT visual match verified on', storeId, {
      title: best.title,
      price: best.price,
      clip: best.clipSimilarity,
      color: best.colorSimilarity
    });
    return {
      storeId,
      exactMatch: true,
      checkedOk: true,
      matchedTitle: best.title,
      price: best.price,
      url: best.url,
      matchScore: best.combinedScore || 0.9,
      note: 'Verified visually via CLIP + color match'
    };
  }

  return {
    storeId,
    exactMatch: false,
    checkedOk: checkedOk,
    price: 0,
    url: null,
    note: 'Rejected visually different designs'
  };
}

/**
 * Fetches a store's live search results from inside the user's Chrome browser and finds the BEST EXACT-MATCH product card.
 * Uses a multi-tier strategy + Flipkart native brand facet + CLIP visual guard so false matches are rejected.
 */
async function fetchExactStoreMatch(storeId, sourceTitle, referencePrice, brandHint, sourceImageUrl) {
  const def = self.NetCheapestEngine.STORES[storeId];
  if (!def) return { storeId, exactMatch: false, checkedOk: false, status: 'blocked', price: 0, url: null, note: 'Unsupported store' };

  const allTokens = self.NetCheapestEngine.tokenizeTitle(sourceTitle);
  const specificTokens = self.NetCheapestEngine.getSpecificModelTokens(sourceTitle, brandHint);
  const fallbackInfo = buildBrandCategoryFallbackQuery(sourceTitle, brandHint);
  const brandPhrase = fallbackInfo.brandPhrase;
  const brandWordSet = new Set(brandPhrase.split(/\\s+/).filter(Boolean));
  const nonBrandTokens = allTokens.filter((t) => !brandWordSet.has(t));

  const queryAttempts = [];
  const seenAttemptKeys = new Set();
  const addAttempt = (q, facetBrand) => {
    const clean = String(q || '').replace(/\\s+/g, ' ').trim();
    const fb = String(facetBrand || '').trim();
    if (clean.length < 2) return;
    const k = clean.toLowerCase() + '||' + fb.toLowerCase();
    if (seenAttemptKeys.has(k)) return;
    seenAttemptKeys.add(k);
    queryAttempts.push({ query: clean, facetBrand: fb });
  };

  // Tier 0: Normalized canonical queries (includes Lily/Lilly spelling variants & stripped SEO noise)
  if (typeof self.NetCheapestEngine.buildNormalizedSearchQueries === 'function') {
    const normalizedQueries = self.NetCheapestEngine.buildNormalizedSearchQueries(sourceTitle, brandHint);
    normalizedQueries.forEach((nq) => addAttempt(nq, ''));
  }

  // Tier 1: Brand + specific model/subject words
  const focusedTokens = allTokens.length
    ? (brandPhrase ? brandPhrase.split(/\\s+/) : [allTokens[0]]).concat(specificTokens.slice(0, 5))
    : [];
  addAttempt(focusedTokens.join(' '), '');

  // Tier 2 (Flipkart): Native brand facet filter with non-brand product query
  if (storeId === 'flipkart' && brandPhrase && nonBrandTokens.length > 0) {
    addAttempt(nonBrandTokens.slice(0, 5).join(' '), brandPhrase);
  }

  // Tier 3: Natural clean title tokens
  addAttempt(allTokens.slice(0, 6).join(' '), '');

  // Tier 4: Brand + category catalog fallback
  if (specificTokens.length > 0) {
    if (storeId === 'flipkart' && brandPhrase && fallbackInfo.categoryPhrase) {
      addAttempt(fallbackInfo.categoryPhrase, brandPhrase);
    }
    if (fallbackInfo.fullQuery) {
      addAttempt(fallbackInfo.fullQuery, '');
    }
  }

  if (!queryAttempts.length) {
    addAttempt(sourceTitle.split(/\\s+/).slice(0, 6).join(' '), '');
  }

  let anyCheckSucceeded = false;
  let unavailableMatch = null;
  const safeSrcImg = normalizeCandidateImageUrl(sourceImageUrl);

  async function passesVisualGuard(candidate) {
    if (!candidate || !safeSrcImg || !candidate.imageUrl) return true;
    const ver = await verifyCandidatesVisually(safeSrcImg, [candidate], 'guard');
    if (!ver || !ver.verified || !Array.isArray(ver.results) || !ver.results.length) return true;
    const vr = ver.results[0];
    if (vr && vr.checked && vr.visualMatch === false) {
      console.log('[NetCheapest][Background] CLIP visual guard rejected false match on', storeId, {
        title: candidate.title,
        clip: vr.clipSimilarity,
        color: vr.colorSimilarity
      });
      return false;
    }
    return true;
  }

  for (const attempt of queryAttempts.slice(0, 5)) {
    const cleanQuery = attempt.query;
    console.log('[NetCheapest][Background] Fetching exact match on:', storeId, 'Query:', cleanQuery);

    if (
      storeId === 'tatacliq' ||
      storeId === 'ajio' ||
      storeId === 'tirabeauty' ||
      storeId === 'croma' ||
      storeId === 'reliancedigital' ||
      storeId === 'myntra' ||
      storeId === 'nykaa'
    ) {
      const apiRes =
        storeId === 'tatacliq'
          ? await fetchTataCliqApiCards(cleanQuery)
          : storeId === 'ajio'
            ? await fetchAjioApiCards(cleanQuery)
            : storeId === 'tirabeauty'
              ? await fetchTiraApiCards(cleanQuery)
              : storeId === 'croma'
                ? await fetchCromaApiCards(cleanQuery)
                : storeId === 'reliancedigital'
                  ? await fetchRelianceDigitalApiCards(cleanQuery)
                  : storeId === 'myntra'
                    ? await fetchMyntraApiCards(cleanQuery)
                    : await fetchNykaaApiCards(cleanQuery);
      if (apiRes.ok) anyCheckSucceeded = true;
      const bestApi = pickBestMatchingCard(apiRes.cards, sourceTitle, referencePrice, brandHint);
      if (bestApi && (await passesVisualGuard(bestApi))) {
        return {
          storeId,
          exactMatch: true,
          checkedOk: true,
          status: 'verified',
          matchedTitle: bestApi.title,
          price: bestApi.price,
          url: bestApi.url,
          matchScore: bestApi.matchScore,
          note: 'Verified exact match'
        };
      }
      if (!unavailableMatch) {
        const unavail = pickUnavailableMatchingCard(apiRes.cards, sourceTitle, brandHint);
        if (unavail) unavailableMatch = unavail;
      }
      continue;
    }

    let endpoint = def.search(cleanQuery);
    if (storeId === 'flipkart' && attempt.facetBrand) {
      endpoint += '&p%5B%5D=' + encodeURIComponent('facets.brand[]=' + attempt.facetBrand);
    }
    const fetched = await fetchStoreHtmlWithFallback(endpoint);
    if (!fetched.ok) continue;

    anyCheckSucceeded = true;
    let cards = [];
    if (storeId === 'amazon') cards = parseAmazonCards(fetched.html);
    else if (storeId === 'flipkart') cards = parseFlipkartCards(fetched.html);
    else cards = parseGenericStoreCards(storeId, fetched.html);

    const bestCandidate = pickBestMatchingCard(cards, sourceTitle, referencePrice, brandHint);
    if (bestCandidate && (await passesVisualGuard(bestCandidate))) {
      return {
        storeId,
        exactMatch: true,
        checkedOk: true,
        status: 'verified',
        matchedTitle: bestCandidate.title,
        price: bestCandidate.price,
        url: bestCandidate.url,
        matchScore: bestCandidate.matchScore,
        note: 'Verified exact match'
      };
    }
    if (!unavailableMatch) {
      const unavail = pickUnavailableMatchingCard(cards, sourceTitle, brandHint);
      if (unavail) unavailableMatch = unavail;
    }
  }

  if (unavailableMatch) {
    return {
      storeId,
      exactMatch: false,
      checkedOk: true,
      status: unavailableMatch.inStock === false ? 'out_of_stock' : 'price_unavailable',
      price: 0,
      url: unavailableMatch.url,
      unavailableOffer: {
        storeId: storeId,
        storeName: def.name,
        matchedTitle: unavailableMatch.title,
        url: unavailableMatch.url,
        status: unavailableMatch.inStock === false ? 'out_of_stock' : 'price_unavailable',
        reason: unavailableMatch.inStock === false ? 'Out of stock' : 'Price unavailable'
      },
      note: unavailableMatch.inStock === false ? 'Out of stock' : 'Price unavailable'
    };
  }

  return {
    storeId,
    exactMatch: false,
    checkedOk: anyCheckSucceeded,
    status: anyCheckSucceeded ? 'not_found' : 'blocked',
    price: 0,
    url: null,
    note: anyCheckSucceeded ? 'No exact same product found' : 'Store blocked background request'
  };
}

const LIVE_WEB_API_ENDPOINTS = Array.from(new Set([
  '__NETCHEAPEST_APP_ORIGIN__/api/visual-compare',
  'http://localhost:3000/api/visual-compare'
]));

const CANONICAL_COMPARE_API_ENDPOINTS = Array.from(new Set([
  '__NETCHEAPEST_APP_ORIGIN__/api/canonical-compare',
  'http://localhost:3000/api/canonical-compare'
]));

// Canonical offer registry keyed by canonicalId (independent of starting retailer URL)
const canonicalOfferCache = new Map();
const inFlightComparisons = new Map();
const CACHE_TTL_MS = 15 * 60 * 1000;
let liveApiCooldownUntil = 0;

/**
 * Syncs browser-verified offers with the backend's unified canonical comparison engine (/api/canonical-compare),
 * returning merged verified offers across all retailers for the same canonical product regardless of starting site.
 */
async function fetchCanonicalMergedComparison(product, directResults, forceRefresh) {
  const browserDiscoveredOffers = [];
  const browserUnavailableOffers = [];
  const browserStatuses = [];

  (Array.isArray(directResults) ? directResults : []).forEach((r) => {
    if (!r || !r.storeId) return;
    const def = self.NetCheapestEngine.STORES[r.storeId];
    const storeName = (def && def.name) || r.storeId;
    browserStatuses.push({
      storeId: r.storeId,
      storeName: storeName,
      status: r.status || (r.exactMatch ? 'verified' : r.checkedOk ? 'not_found' : 'blocked'),
      checkedOk: Boolean(r.exactMatch || r.checkedOk),
      reason: r.note || ''
    });
    if (r.exactMatch && r.price > 0 && r.url) {
      browserDiscoveredOffers.push({
        storeId: r.storeId,
        storeName: storeName,
        matchedTitle: r.matchedTitle || '',
        price: r.price,
        url: r.url,
        matchScore: r.matchScore || 0.85,
        inStock: true,
        verifiedAt: new Date().toISOString()
      });
    } else if (r.unavailableOffer) {
      browserUnavailableOffers.push(r.unavailableOffer);
    }
  });

  const payload = {
    title: (product.title || '').trim(),
    brand: (product.brand || '').trim(),
    currentSite: product.siteName || '',
    currentSiteId: product.siteId || '',
    currentPrice: Number(product.currentPrice || product.price) || 0,
    currentUrl: product.url || '',
    imageUrl: product.image && /^https?:\\/\\//i.test(product.image) ? product.image : '',
    browserDiscoveredOffers: browserDiscoveredOffers,
    browserUnavailableOffers: browserUnavailableOffers,
    browserStatuses: browserStatuses,
    forceRefresh: Boolean(forceRefresh)
  };

  for (const endpoint of CANONICAL_COMPARE_API_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 14000);
      let res;
      try {
        res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'include',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } catch (credErr) {
        res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'omit',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }
      clearTimeout(timeoutId);
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      if (data && Array.isArray(data.stores)) {
        return data;
      }
    } catch (e) {
      // Try next endpoint
    }
  }
  return null;
}

/**
 * Calls NetCheapest's live visual + web comparison backend to identify generic titles
 * and discover verified cross-store offers.
 */
async function fetchLiveWebComparison(product) {
  if (Date.now() < liveApiCooldownUntil) {
    const secs = Math.max(1, Math.ceil((liveApiCooldownUntil - Date.now()) / 1000));
    return {
      success: false,
      rateLimited: true,
      matches: [],
      error: 'Live visual search quota cooldown (' + secs + 's remaining). Use Picture Search or Google Lens below.'
    };
  }

  const payload = {
    imageUrl: product.image && /^https:\\/\\//i.test(product.image) ? product.image : undefined,
    productTitle: (product.title || '').trim(),
    brand: (product.brand || '').trim(),
    currentPrice: Number(product.currentPrice || product.price) || undefined,
    currentSite: product.siteName || ''
  };

  let lastError = 'Could not reach live comparison server';
  for (const endpoint of LIVE_WEB_API_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 20000);

      let res;
      try {
        res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'include',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } catch (credErr) {
        res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'omit',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }
      clearTimeout(timeoutId);

      const data = await res.json().catch(() => null);

      if (res.status === 429 || (data && data.code === 'RATE_LIMITED')) {
        const retrySecs = Number(data && data.retryAfterSeconds) || 60;
        liveApiCooldownUntil = Date.now() + retrySecs * 1000;
        return {
          success: false,
          rateLimited: true,
          matches: [],
          error: (data && data.error) || 'Live visual search temporarily reached its quota limit.'
        };
      }

      if (!res.ok) {
        lastError = (data && data.error) || ('Server returned HTTP ' + res.status);
        continue;
      }

      if (data && Array.isArray(data.matches)) {
        return {
          success: true,
          rateLimited: false,
          matches: data.matches,
          identifiedProduct: data.identifiedProduct || null
        };
      }
    } catch (err) {
      lastError = err && err.message ? err.message : 'Network error';
    }
  }

  return { success: false, rateLimited: false, matches: [], error: lastError };
}

function mergeCanonicalPool(canonicalId, product, directResults, webMeta, canonicalBackendData) {
  const existing = canonicalOfferCache.get(canonicalId);
  const now = Date.now();
  const isFreshExisting = existing && now - existing.ts < CACHE_TTL_MS;
  const offerMap = new Map(isFreshExisting && existing.offerMap ? existing.offerMap.entries() : []);
  const checkedSet = new Set(isFreshExisting && existing.checkedSet ? Array.from(existing.checkedSet) : []);
  const failedMap = new Map();
  const unavailableMap = new Map();

  // Record current verified page offer into canonical pool so switching to another retailer remembers it!
  if (product && product.siteId && product.currentPrice > 0 && product.url) {
    const normCurrentId = self.NetCheapestEngine.normalizeStoreKey(product.siteId);
    const currentDef = self.NetCheapestEngine.STORES[normCurrentId];
    const currentName = (currentDef && currentDef.name) || product.siteName || product.siteId;
    offerMap.set(normCurrentId, {
      storeId: normCurrentId,
      storeName: currentName,
      matchedTitle: product.title || '',
      price: Math.round(Number(product.currentPrice)),
      url: product.url,
      matchScore: 1,
      ts: now
    });
    checkedSet.add(currentName);
  }

  (Array.isArray(directResults) ? directResults : []).forEach((r) => {
    if (!r || !r.storeId) return;
    const def = self.NetCheapestEngine.STORES[r.storeId];
    const sName = (def && def.name) || r.storeId;
    if (r.exactMatch && r.price > 0 && r.url) {
      offerMap.set(r.storeId, {
        storeId: r.storeId,
        storeName: sName,
        matchedTitle: r.matchedTitle || '',
        price: r.price,
        url: r.url,
        matchScore: r.matchScore || 0.85,
        ts: now
      });
      checkedSet.add(sName);
    } else if (r.checkedOk) {
      checkedSet.add(sName);
      if (r.unavailableOffer) {
        unavailableMap.set(r.storeId, r.unavailableOffer);
      }
    } else if (!checkedSet.has(sName)) {
      failedMap.set(r.storeId, { storeId: r.storeId, storeName: sName, status: r.status || 'blocked', reason: r.note || 'Could not access store' });
    }
  });

  if (canonicalBackendData) {
    if (Array.isArray(canonicalBackendData.stores)) {
      canonicalBackendData.stores.forEach((s) => {
        if (!s || !(s.price > 0) || !s.url) return;
        const normId = self.NetCheapestEngine.normalizeStoreKey(s.storeId || s.storeName);
        if (!normId) return;
        offerMap.set(normId, {
          storeId: normId,
          storeName: s.storeName || (self.NetCheapestEngine.STORES[normId] && self.NetCheapestEngine.STORES[normId].name) || normId,
          matchedTitle: s.matchedTitle || '',
          price: Math.round(Number(s.price)),
          url: s.url,
          matchScore: s.matchScore || 0.85,
          ts: now
        });
        checkedSet.add(s.storeName || normId);
        failedMap.delete(normId);
      });
    }
    if (Array.isArray(canonicalBackendData.checkedStores)) {
      canonicalBackendData.checkedStores.forEach((n) => {
        if (n) checkedSet.add(n);
      });
    }
    if (Array.isArray(canonicalBackendData.failedStores)) {
      canonicalBackendData.failedStores.forEach((f) => {
        if (f && f.storeName && !checkedSet.has(f.storeName)) {
          failedMap.set(f.storeId || f.storeName, f);
        }
      });
    }
    if (Array.isArray(canonicalBackendData.unavailableStores)) {
      canonicalBackendData.unavailableStores.forEach((u) => {
        if (u && u.storeName) {
          unavailableMap.set(u.storeId || u.storeName, u);
        }
      });
    }
  }

  const unverifiedList = canonicalBackendData && Array.isArray(canonicalBackendData.unverifiedOffers)
    ? canonicalBackendData.unverifiedOffers.filter((u) => u && u.storeName && !offerMap.has(self.NetCheapestEngine.normalizeStoreKey(u.storeId || u.storeName)))
    : (isFreshExisting && Array.isArray(existing.unverifiedList) ? existing.unverifiedList : []);
  const genuineHistory = canonicalBackendData && Array.isArray(canonicalBackendData.history) && canonicalBackendData.history.length > 0
    ? canonicalBackendData.history
    : (isFreshExisting && Array.isArray(existing.history) ? existing.history : []);

  canonicalOfferCache.set(canonicalId, {
    ts: now,
    offerMap: offerMap,
    checkedSet: checkedSet,
    failedList: Array.from(failedMap.values()),
    unavailableList: Array.from(unavailableMap.values()),
    unverifiedList: unverifiedList,
    history: genuineHistory,
    webMeta: webMeta
  });

  return canonicalOfferCache.get(canonicalId);
}

async function runLiveComparison(product, options) {
  const opts = options || {};
  const includeLiveAi = opts.includeLiveAi !== false;
  const forceRefresh = Boolean(opts.forceRefresh);
  const cleanTitle = (product.title || '').trim();
  const canonicalId = self.NetCheapestEngine.buildCanonicalId(cleanTitle, product.brand || '');

  if (forceRefresh) {
    canonicalOfferCache.delete(canonicalId);
  }

  const cachedPool = !forceRefresh ? canonicalOfferCache.get(canonicalId) : null;
  if (cachedPool && includeLiveAi && Date.now() - cachedPool.ts < CACHE_TTL_MS && cachedPool.offerMap.size >= 2) {
    // Re-project cached canonical verified offers onto the current tab's retailer & price!
    const projectedPool = mergeCanonicalPool(canonicalId, product, [], cachedPool.webMeta || { success: true, matches: [] }, null);
    const overrides = {};
    const extraMatches = [];
    projectedPool.offerMap.forEach((o, sid) => {
      if (sid === self.NetCheapestEngine.normalizeStoreKey(product.siteId)) return;
      if (self.NetCheapestEngine.STORES[sid]) {
        overrides[sid] = {
          storeId: sid,
          exactMatch: true,
          checkedOk: true,
          status: 'verified',
          matchedTitle: o.matchedTitle,
          price: o.price,
          url: o.url,
          matchScore: o.matchScore,
          note: 'Verified canonical offer'
        };
      } else {
        extraMatches.push({
          siteName: o.storeName,
          matchedTitle: o.matchedTitle,
          price: o.price,
          url: o.url,
          note: 'Verified canonical offer'
        });
      }
    });
    return self.NetCheapestEngine.compareProductPrices(product, overrides, {
      ...(projectedPool.webMeta || {}),
      success: true,
      matches: extraMatches.concat((projectedPool.webMeta && projectedPool.webMeta.matches) || []),
      checkedStores: Array.from(projectedPool.checkedSet),
      failedStores: projectedPool.failedList,
      unverifiedOffers: projectedPool.unverifiedList || [],
      unavailableStores: projectedPool.unavailableList,
      history: projectedPool.history || []
    });
  }

  const requestKey = (includeLiveAi ? 'full::' : 'fast::') + canonicalId + '::' + (product.siteId || '') + '::' + (forceRefresh ? 'refresh' : 'std');
  if (inFlightComparisons.has(requestKey)) {
    return inFlightComparisons.get(requestKey);
  }

  const job = (async () => {
    const storeIds = self.NetCheapestEngine.selectTargetStores(cleanTitle, product.siteId);
    const otherStores = storeIds.filter((id) => id !== product.siteId);
    const hasSpecificModel = self.NetCheapestEngine.hasSpecificModelIdentifier(cleanTitle, product.brand || '');
    const srcImg = product.image || '';

    console.log(
      '[NetCheapest][Background] v2.7.0 Running canonical comparison for:',
      canonicalId,
      'Current site:',
      product.siteName,
      'Current price:',
      product.currentPrice,
      'ForceRefresh:',
      forceRefresh
    );

    let webMeta = { success: false, rateLimited: false, matches: [], error: '' };
    let directResults = [];

    if (hasSpecificModel) {
      const pair = await Promise.all([
        includeLiveAi
          ? fetchLiveWebComparison(product)
          : Promise.resolve({ success: false, rateLimited: false, matches: [], error: '' }),
        Promise.all(
          otherStores.map((id) => fetchExactStoreMatch(id, cleanTitle, product.currentPrice || 0, product.brand || '', srcImg))
        )
      ]);
      webMeta = pair[0];
      directResults = pair[1];

      const anyExactDirect = directResults.some((r) => r && r.exactMatch);
      const visualModelQuery =
        webMeta && webMeta.identifiedProduct && typeof webMeta.identifiedProduct.searchQueryUsed === 'string' && webMeta.identifiedProduct.searchQueryUsed.trim()
          ? webMeta.identifiedProduct.searchQueryUsed.trim()
          : (webMeta && webMeta.identifiedProduct && typeof webMeta.identifiedProduct.name === 'string'
              ? webMeta.identifiedProduct.name.trim()
              : '');
      const visualBrand =
        webMeta && webMeta.identifiedProduct && typeof webMeta.identifiedProduct.brand === 'string'
          ? webMeta.identifiedProduct.brand.trim()
          : (product.brand || '');
      if (
        !anyExactDirect &&
        visualModelQuery &&
        visualModelQuery.toLowerCase() !== cleanTitle.toLowerCase() &&
        self.NetCheapestEngine.hasSpecificModelIdentifier(visualModelQuery, visualBrand)
      ) {
        directResults = await Promise.all(
          otherStores.map((id) => fetchExactStoreMatch(id, visualModelQuery, product.currentPrice || 0, visualBrand, srcImg))
        );
      }
    } else if (srcImg) {
      const visualStores = otherStores.filter((id) => id === 'flipkart' || id === 'amazon' || id === 'ajio' || id === 'tatacliq').slice(0, 3);
      const pair = await Promise.all([
        includeLiveAi
          ? fetchLiveWebComparison(product)
          : Promise.resolve({ success: false, rateLimited: false, matches: [], error: '' }),
        Promise.all(
          visualStores.map((id) => fetchVisualOnlyStoreMatch(id, cleanTitle, product.currentPrice || 0, product.brand || '', srcImg))
        )
      ]);
      webMeta = pair[0];
      directResults = pair[1];

      const anyVisualDirect = directResults.some((r) => r && r.exactMatch);
      const visualModelQuery =
        webMeta && webMeta.identifiedProduct && typeof webMeta.identifiedProduct.searchQueryUsed === 'string' && webMeta.identifiedProduct.searchQueryUsed.trim()
          ? webMeta.identifiedProduct.searchQueryUsed.trim()
          : '';
      const visualBrand =
        webMeta && webMeta.identifiedProduct && typeof webMeta.identifiedProduct.brand === 'string'
          ? webMeta.identifiedProduct.brand.trim()
          : (product.brand || '');
      if (!anyVisualDirect && visualModelQuery && self.NetCheapestEngine.hasSpecificModelIdentifier(visualModelQuery, visualBrand)) {
        directResults = await Promise.all(
          otherStores.map((id) => fetchExactStoreMatch(id, visualModelQuery, product.currentPrice || 0, visualBrand, srcImg))
        );
      }
    }

    // Sync with canonical cross-retailer backend so Amazon/Myntra/Flipkart/Website share verified offers
    const canonicalBackendData = await fetchCanonicalMergedComparison(product, directResults, forceRefresh);
    const pool = mergeCanonicalPool(canonicalId, product, directResults, webMeta, canonicalBackendData);

    const overrides = {};
    directResults.forEach((r) => {
      overrides[r.storeId] = r;
    });

    const extraCanonicalMatches = [];
    const currentNormId = self.NetCheapestEngine.normalizeStoreKey(product.siteId);
    pool.offerMap.forEach((o, sid) => {
      if (sid === currentNormId) return;
      if (self.NetCheapestEngine.STORES[sid]) {
        if (!overrides[sid] || !overrides[sid].exactMatch) {
          overrides[sid] = {
            storeId: sid,
            exactMatch: true,
            checkedOk: true,
            status: 'verified',
            matchedTitle: o.matchedTitle,
            price: o.price,
            url: o.url,
            matchScore: o.matchScore,
            note: 'Verified across checked stores'
          };
        }
      } else {
        extraCanonicalMatches.push({
          siteName: o.storeName,
          matchedTitle: o.matchedTitle,
          price: o.price,
          url: o.url,
          note: 'Verified across checked stores'
        });
      }
    });

    const mergedMeta = {
      ...webMeta,
      success: Boolean(webMeta.success || (canonicalBackendData && canonicalBackendData.stores && canonicalBackendData.stores.length > 0) || pool.checkedSet.size > 1),
      matches: extraCanonicalMatches.concat(webMeta.matches || []),
      checkedStores: Array.from(pool.checkedSet),
      failedStores: pool.failedList,
      unverifiedOffers: pool.unverifiedList || [],
      unavailableStores: pool.unavailableList,
      history: pool.history || []
    };

    const comparison = self.NetCheapestEngine.compareProductPrices(product, overrides, mergedMeta);

    console.log('[NetCheapest][Background] Canonical verified comparison:', {
      canonicalId: canonicalId,
      totalMatches: comparison && comparison.stores ? comparison.stores.length : 0,
      checkedStores: comparison && comparison.checkedStores ? comparison.checkedStores.length : 0,
      failedStores: comparison && comparison.failedStores ? comparison.failedStores.length : 0,
      hasCheaperElsewhere: comparison && comparison.hasCheaperElsewhere,
      lowestStore: comparison && comparison.lowestStore,
      lowestPrice: comparison && comparison.lowestPrice
    });
    return comparison;
  })();

  inFlightComparisons.set(requestKey, job);
  try {
    return await job;
  } finally {
    inFlightComparisons.delete(requestKey);
  }
}

async function checkTrackedPrices(callback) {
  chrome.storage.local.get(['priceTrackers', 'settings'], async (res) => {
    const trackers = res.priceTrackers || [];
    const settings = res.settings || { notifyPriceDrop: true };
    let dealsHit = 0;

    for (const item of trackers) {
      if (!item.title) continue;
      try {
        const comp = await runLiveComparison(
          {
            title: item.title,
            currentPrice: item.currentPrice,
            siteId: item.siteId || 'search',
            siteName: item.siteName,
            url: item.url
          },
          { includeLiveAi: false, forceRefresh: false }
        );
        if (comp && comp.lowestPrice > 0) {
          item.lowestPrice = comp.lowestPrice;
          item.lowestStore = comp.lowestStore;
          if (comp.lowestStoreUrl) item.url = comp.lowestStoreUrl;
          if (comp.lowestPrice <= item.targetPrice) {
            dealsHit += 1;
            item.alertTriggered = true;
            item.lastAlertDate = new Date().toISOString();
          }
        }
      } catch (e) {
        // Continue checking remaining trackers
      }
    }

    if (dealsHit > 0 && settings.notifyPriceDrop) {
      chrome.action.setBadgeText({ text: 'DEAL' });
      chrome.action.setBadgeBackgroundColor({ color: '#2E7D63' });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }

    chrome.storage.local.set({ priceTrackers: trackers }, () => {
      if (callback) callback({ trackers, dealsHit });
    });
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('[NetCheapest][Background] Message received:', message && message.action);

  if (
    message.action === 'LIVE_COMPARE_PRODUCT' ||
    message.action === 'FAST_COMPARE_PRODUCT' ||
    message.action === 'REFRESH_COMPARE_PRODUCT'
  ) {
    const includeLiveAi = message.action !== 'FAST_COMPARE_PRODUCT';
    const forceRefresh = message.action === 'REFRESH_COMPARE_PRODUCT';
    runLiveComparison(message.product, { includeLiveAi: includeLiveAi, forceRefresh: forceRefresh })
      .then((comparison) => sendResponse({ success: true, comparison }))
      .catch((err) => {
        console.error('[NetCheapest][Background] Compare error:', err);
        const fallback = self.NetCheapestEngine.compareProductPrices(message.product, {});
        sendResponse({ success: false, error: err.message, comparison: fallback });
      });
    return true;
  }

  if (message.action === 'COMPARE_PRODUCT') {
    const result = self.NetCheapestEngine.compareProductPrices(message.product, {});
    sendResponse({ success: true, comparison: result });
    return false;
  }

  if (message.action === 'CHECK_WATCHLIST_NOW') {
    checkTrackedPrices((info) => sendResponse({ success: true, ...info }));
    return true;
  }

  return false;
});
`;

const CONTENT_CSS = `/* NetCheapest India - On-Page Floating Banner & Modal */

#netcheapest-floating-badge {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 2147483647;
  font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  box-sizing: border-box;
  animation: ncPastelSlideIn 0.32s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes ncPastelSlideIn {
  from {
    transform: translateY(32px) scale(0.96);
    opacity: 0;
  }
  to {
    transform: translateY(0) scale(1);
    opacity: 1;
  }
}

.nc-badge-card {
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid #DFD6EC;
  box-shadow: 0 20px 44px -16px rgba(62, 48, 86, 0.22);
  border-radius: 18px;
  padding: 14px 16px;
  color: #26212C;
  display: flex;
  align-items: center;
  gap: 14px;
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
  max-width: 410px;
}

.nc-badge-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 24px 48px -16px rgba(62, 48, 86, 0.28);
}

.nc-badge-icon {
  width: 44px;
  height: 44px;
  background: linear-gradient(135deg, #DDF2E8, #E7DFF7);
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  font-weight: 700;
  color: #1A5943;
  flex-shrink: 0;
}

.nc-badge-content {
  flex: 1;
  min-width: 0;
}

.nc-badge-title {
  font-size: 11px;
  color: #1E6A4E;
  font-weight: 700;
  margin-bottom: 2px;
}

.nc-badge-main {
  font-size: 17px;
  font-weight: 800;
  color: #26212C;
  font-variant-numeric: tabular-nums;
}

.nc-badge-sub {
  font-size: 12px;
  color: #6B627A;
  margin-top: 2px;
}

.nc-badge-sub strong {
  color: #1A5943;
}

.nc-badge-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.nc-badge-notify-btn {
  background: #FDF0EC;
  border: 1px solid #F2D8CF;
  color: #8A443A;
  padding: 6px 10px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.2s ease;
}

.nc-badge-notify-btn:hover {
  background: #F9DFD7;
}

.nc-badge-close {
  background: #F4F0F7;
  border: none;
  color: #6E647D;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  transition: background 0.2s ease;
  flex-shrink: 0;
}

.nc-badge-close:hover {
  background: #FBE4DF;
  color: #8A443A;
}

/* Modal Overlay */
#netcheapest-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(38, 33, 44, 0.35);
  backdrop-filter: blur(6px);
  z-index: 2147483647;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.nc-modal-card {
  background: #FFFFFF;
  border: 1px solid #E5DCEB;
  border-radius: 24px;
  width: 100%;
  max-width: 490px;
  padding: 24px;
  color: #26212C;
  box-shadow: 0 28px 60px -20px rgba(48, 37, 66, 0.3);
  font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}

.nc-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid #F1ECF4;
  padding-bottom: 14px;
  margin-bottom: 16px;
}

.nc-modal-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 800;
  font-size: 18px;
  color: #26212C;
}

.nc-modal-brand-badge {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: #EAF7F1;
  color: #1A5943;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.nc-modal-close-btn {
  background: #F4F0F7;
  border: none;
  color: #5C5368;
  font-size: 18px;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  cursor: pointer;
}

.nc-deal-box {
  background: #EAF7F1;
  border: 1px solid #CCEAD9;
  border-radius: 16px;
  padding: 16px;
  margin-bottom: 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.nc-deal-label {
  font-size: 12px;
  color: #1E6049;
  font-weight: 700;
}

.nc-deal-price {
  font-size: 26px;
  font-weight: 800;
  color: #154534;
  margin: 2px 0;
  font-variant-numeric: tabular-nums;
}

.nc-deal-savings {
  font-size: 12px;
  color: #2B6B54;
  font-weight: 600;
}

.nc-btn-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-end;
}

.nc-buy-btn {
  background: #2E7D63;
  color: #FFFFFF;
  padding: 9px 16px;
  border-radius: 12px;
  text-decoration: none;
  font-weight: 700;
  font-size: 12px;
  white-space: nowrap;
}

.nc-buy-btn:hover {
  background: #23634E;
}

.nc-notify-quick-btn {
  background: #FFFFFF;
  border: 1px solid #ECCFC5;
  color: #8A443A;
  padding: 6px 12px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}

.nc-store-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 220px;
  overflow-y: auto;
}

.nc-store-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 14px;
  background: #FAF8FB;
  border-radius: 12px;
  border: 1px solid #EFEAF3;
  text-decoration: none;
  color: inherit;
}

.nc-store-row.nc-lowest {
  background: #F2FBF6;
  border-color: #CBEBD9;
}

.nc-store-name {
  font-weight: 700;
  font-size: 13px;
  color: #26212C;
}

.nc-store-price {
  font-weight: 800;
  font-size: 15px;
  color: #26212C;
  font-variant-numeric: tabular-nums;
}

.nc-store-ship {
  font-size: 11px;
  color: #736982;
}

.nc-rel-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 2px 6px;
  border-radius: 6px;
  font-size: 10px;
  font-weight: 700;
}
.nc-rel-tag.lower { background: #EAF7F1; color: #174D3B; }
.nc-rel-tag.same { background: #F3EFFB; color: #453563; }
.nc-rel-tag.higher { background: #FDF0EC; color: #7C3A32; }
.nc-rel-tag.current { background: #F4F1F8; color: #5A4C73; }

.nc-visual-row {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}
.nc-visual-btn {
  flex: 1;
  text-align: center;
  text-decoration: none;
  padding: 9px 10px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 700;
}
.nc-visual-btn.primary {
  background: #F3EFFB;
  border: 1px solid #DFD5F2;
  color: #453563;
}
.nc-visual-btn.secondary {
  background: #EDF4FC;
  border: 1px solid #D1E3F7;
  color: #214E7A;
}

.nc-ref-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
  background: #FAF8FB;
  border: 1px solid #EFEAF3;
  border-radius: 14px;
  padding: 8px 10px;
}
.nc-ref-thumb {
  width: 44px;
  height: 52px;
  border-radius: 9px;
  object-fit: cover;
  border: 1px solid #EAE4EC;
  background: #FFFFFF;
  flex-shrink: 0;
}

.nc-modal-refresh-btn {
  background: #F4F0F7;
  border: 1px solid #DFD5F2;
  color: #453563;
  padding: 5px 10px;
  border-radius: 9px;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}
.nc-modal-refresh-btn:hover { background: #EAE2F7; }
.nc-coverage-note {
  margin-top: 8px;
  font-size: 11px;
  color: #6E647D;
  line-height: 1.4;
}
.nc-store-row.nc-unavailable {
  opacity: 0.78;
  background: #F9F7FA;
}

.nc-toast-alert {
  position: fixed;
  top: 24px;
  right: 24px;
  background: #EAF7F1;
  border: 1px solid #BFE4D1;
  color: #174D3B;
  padding: 12px 18px;
  border-radius: 14px;
  font-weight: 700;
  font-size: 12px;
  z-index: 2147483647;
  box-shadow: 0 14px 32px -12px rgba(23, 77, 59, 0.25);
}
`;

const CONTENT_JS = `/**
 * NetCheapest India Content Script (v2.0.0)
 *  - Only shows another store when it has the EXACT SAME product & model at a verified price.
 *  - Prompts Google Lens / Picture Search whenever a site omits the model name in the title.
 *  - Clicking Open Deal redirects directly to that specific verified product page.
 */
(function () {
  if (window.__NETCHEAPEST_CONTENT_LOADED__) return;
  window.__NETCHEAPEST_CONTENT_LOADED__ = true;

  let detectedProduct = null;
  let comparisonResult = null;
  let lastAnalyzedUrl = '';

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function runProductAnalysis(onComplete, options) {
    const opts = options || {};
    const includeLiveAi = Boolean(opts.includeLiveAi);

    if (!window.NetCheapestDetector || !window.NetCheapestDetector.isShoppingSite()) {
      if (onComplete) onComplete(null, null);
      return;
    }

    const product = window.NetCheapestDetector.detectProduct();
    if (!product || !product.title || product.title.length < 3 || product.currentPrice <= 0) {
      // Clear stale badge if user navigated back to a search/filter page
      const oldBadge = document.getElementById('netcheapest-floating-badge');
      if (oldBadge) oldBadge.remove();
      detectedProduct = null;
      comparisonResult = null;
      lastAnalyzedUrl = window.location.href;
      if (onComplete) onComplete(null, null);
      return;
    }

    detectedProduct = product;
    lastAnalyzedUrl = window.location.href;

    // If the page title omits the exact model/subject (e.g. "LITTLE GINNIE Cotton Soft Toy" without "Unicorn"),
    // automatically use live visual identification so the floating badge still finds the cheaper listing!
    const titleNeedsVisualId =
      window.NetCheapestEngine &&
      typeof window.NetCheapestEngine.hasSpecificModelIdentifier === 'function' &&
      !window.NetCheapestEngine.hasSpecificModelIdentifier(product.title, product.brand || '') &&
      Boolean(product.image);
    const actionName = (includeLiveAi || titleNeedsVisualId) ? 'LIVE_COMPARE_PRODUCT' : 'FAST_COMPARE_PRODUCT';
    console.log('[NetCheapest][Content] Step 2 - Requesting', actionName, 'for:', {
      title: product.title,
      brand: product.brand || '',
      currentPrice: product.currentPrice,
      site: product.siteName
    });

    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage(
        { action: actionName, product: product },
        (resp) => {
          if (chrome.runtime.lastError) {
            console.warn('[NetCheapest][Content] Background error:', chrome.runtime.lastError.message);
            comparisonResult = window.NetCheapestEngine.compareProductPrices(product, {});
          } else if (resp && resp.comparison) {
            comparisonResult = resp.comparison;
          } else {
            comparisonResult = window.NetCheapestEngine.compareProductPrices(product, {});
          }

          persistAndShowBadge(product, comparisonResult);
          if (onComplete) onComplete(detectedProduct, comparisonResult);
        }
      );
    } else {
      comparisonResult = window.NetCheapestEngine.compareProductPrices(product, {});
      persistAndShowBadge(product, comparisonResult);
      if (onComplete) onComplete(detectedProduct, comparisonResult);
    }
  }

  function persistAndShowBadge(product, comp) {
    if (!comp) return;
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({
        activeProduct: product,
        activeComparison: comp,
        activeTabUrl: window.location.href,
        lastUpdated: new Date().toISOString()
      });

      chrome.storage.local.get(['settings'], (res) => {
        const autoShow = res.settings ? res.settings.autoShowBadge !== false : true;
        if (autoShow) injectFloatingBadge(comp);
      });
    } else {
      injectFloatingBadge(comp);
    }
  }

  function injectFloatingBadge(data) {
    const existing = document.getElementById('netcheapest-floating-badge');
    if (existing) existing.remove();
    const fmt = window.NetCheapestEngine.formatINR;

    const badgeContainer = document.createElement('div');
    badgeContainer.id = 'netcheapest-floating-badge';

    const checkedCount = Array.isArray(data.checkedStores) ? data.checkedStores.length : (data.stores ? data.stores.length : 1);
    const hasCompletedMultiStoreCheck = Boolean(data.webSearchSuccess) && checkedCount >= 2;
    const titleText = data.hasCheaperElsewhere
      ? 'Same product cheaper at ' + escapeHtml(data.lowestStore)
      : data.needsVisualMatch
        ? 'Generic title — match exact photo'
        : hasCompletedMultiStoreCheck
          ? 'Lowest verified price among checked stores'
          : 'Checking Indian stores...';
    const mainPriceText = fmt(data.lowestPrice);
    const subText = data.hasCheaperElsewhere
      ? 'Save <strong>' + fmt(data.potentialSavings) + ' (' + data.savingsPercent + '%)</strong> · Cheaper on ' + escapeHtml(data.lowestStore)
      : data.needsVisualMatch
        ? 'Page omits model name · Use <strong>Google Lens</strong> to match exact item'
        : hasCompletedMultiStoreCheck
          ? 'Checked ' + checkedCount + ' stores · Lowest on <strong>' + escapeHtml(data.product.siteName) + '</strong>'
          : 'Detected on <strong>' + escapeHtml(data.product.siteName) + '</strong> · Click to compare';

    const primaryActionHtml = data.hasCheaperElsewhere && data.lowestStoreUrl
      ? '<a class="nc-badge-notify-btn" id="nc-quick-deal-link" href="' + escapeHtml(data.lowestStoreUrl) + '" target="_blank" rel="noreferrer" style="background:#2E7D63;color:#FFFFFF;text-decoration:none;border-color:#2E7D63;">Open Deal ↗</a>'
      : data.needsVisualMatch && data.googleLensUrl
        ? '<a class="nc-badge-notify-btn" id="nc-quick-deal-link" href="' + escapeHtml(data.googleLensUrl) + '" target="_blank" rel="noreferrer" style="background:#453563;color:#FFFFFF;text-decoration:none;border-color:#453563;">Google Lens ↗</a>'
        : '<button class="nc-badge-notify-btn" id="nc-quick-notify-btn">Alert</button>';

    badgeContainer.innerHTML =
      '<div class="nc-badge-card" id="nc-badge-trigger">' +
        '<div class="nc-badge-icon">₹</div>' +
        '<div class="nc-badge-content">' +
          '<div class="nc-badge-title">' + titleText + '</div>' +
          '<div class="nc-badge-main">' + mainPriceText + '</div>' +
          '<div class="nc-badge-sub">' + subText + '</div>' +
        '</div>' +
        '<div class="nc-badge-actions">' +
          primaryActionHtml +
          '<button class="nc-badge-close" id="nc-badge-close-btn" aria-label="Dismiss">&times;</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(badgeContainer);

    document.getElementById('nc-badge-close-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      badgeContainer.remove();
    });

    const quickDealLink = document.getElementById('nc-quick-deal-link');
    if (quickDealLink) {
      quickDealLink.addEventListener('click', (e) => {
        e.stopPropagation();
      });
    }

    const quickNotifyBtn = document.getElementById('nc-quick-notify-btn');
    if (quickNotifyBtn) {
      quickNotifyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        createPriceDropWatch(data);
      });
    }

    document.getElementById('nc-badge-trigger').addEventListener('click', () => {
      showComparisonModal(data);
      if (!data.webSearchSuccess && !data.webSearchRateLimited) {
        runProductAnalysis((_prod, upgraded) => {
          if (upgraded && document.getElementById('netcheapest-modal-overlay')) {
            showComparisonModal(upgraded);
          }
        }, { includeLiveAi: true });
      }
    });
  }

  function showComparisonModal(data) {
    const existing = document.getElementById('netcheapest-modal-overlay');
    if (existing) existing.remove();
    const fmt = window.NetCheapestEngine.formatINR;

    const modalOverlay = document.createElement('div');
    modalOverlay.id = 'netcheapest-modal-overlay';

    const displayStores = data.stores || [];
    const unverifiedOffers = Array.isArray(data.unverifiedOffers) ? data.unverifiedOffers : [];
    const unavailableStores = Array.isArray(data.unavailableStores) ? data.unavailableStores : [];
    const checkedStores = Array.isArray(data.checkedStores) ? data.checkedStores : displayStores.map((s) => s.storeName);
    const failedStores = Array.isArray(data.failedStores) ? data.failedStores : [];
    const hasCompletedMultiStoreCheck = Boolean(data.webSearchSuccess) && checkedStores.length >= 2;

    const storeRowsHtml = displayStores
      .map((s) => {
        const isLowest = s.price === data.lowestPrice;
        const relClass = s.priceRelation || (s.source === 'current' ? 'current' : 'same');
        const relText = s.relationLabel || (s.source === 'current' ? 'Current page' : 'Verified match');
        const subParts = [];
        if (s.extraVsCheapestLabel) subParts.push(s.extraVsCheapestLabel);
        if (s.source === 'current') {
          if (!s.extraVsCheapestLabel) subParts.push('Current opened page');
        } else if (s.matchedTitle) {
          subParts.push(s.matchedTitle.substring(0, 48));
        } else if (s.note) {
          subParts.push(s.note);
        }
        return (
          '<a href="' + escapeHtml(s.url) + '" target="_blank" rel="noreferrer" class="nc-store-row ' + (isLowest ? 'nc-lowest' : '') + '">' +
            '<div style="min-width:0;padding-right:10px;">' +
              '<div class="nc-store-name">' + escapeHtml(s.storeName) + '<span class="nc-rel-tag ' + escapeHtml(relClass) + '">' + escapeHtml(relText) + '</span></div>' +
              '<div class="nc-store-ship">' + escapeHtml(subParts.join(' · ')) + '</div>' +
            '</div>' +
            '<div class="nc-store-price">' + fmt(s.price) + '</div>' +
          '</a>'
        );
      })
      .join('');

    const unverifiedHtml = unverifiedOffers.length > 0
      ? '<div style="font-size:11px;font-weight:700;color:#8A443A;margin:10px 0 6px;">Unverified listings (excluded from lowest price)</div>' +
        unverifiedOffers
          .map((u) => (
            '<div class="nc-store-row nc-unavailable">' +
              '<div style="min-width:0;padding-right:10px;">' +
                '<div class="nc-store-name">' + escapeHtml(u.storeName) + '</div>' +
                '<div class="nc-store-ship">' + escapeHtml((u.reason || 'Could not be verified').substring(0, 56)) + '</div>' +
              '</div>' +
              '<div style="font-size:11px;font-weight:700;color:#8A443A;white-space:nowrap;">Unverified</div>' +
            '</div>'
          ))
          .join('')
      : '';

    const unavailableHtml = unverifiedHtml + (unavailableStores.length > 0
      ? '<div style="font-size:11px;font-weight:700;color:#756B84;margin:10px 0 6px;">Unavailable listings</div>' +
        unavailableStores
          .map((u) => (
            '<a href="' + escapeHtml(u.url || '#') + '" target="_blank" rel="noreferrer" class="nc-store-row nc-unavailable">' +
              '<div style="min-width:0;padding-right:10px;">' +
                '<div class="nc-store-name">' + escapeHtml(u.storeName) + '</div>' +
                '<div class="nc-store-ship">' + escapeHtml((u.matchedTitle || '').substring(0, 46)) + '</div>' +
              '</div>' +
              '<div style="font-size:11px;font-weight:700;color:#8A443A;white-space:nowrap;">' + escapeHtml(u.reason || 'Price unavailable') + '</div>' +
            '</a>'
          ))
          .join('')
      : '');

    const coverageNoteHtml = '';

    const actionBtnHtml = data.hasCheaperElsewhere
      ? '<a href="' + escapeHtml(data.lowestStoreUrl) + '" target="_blank" rel="noreferrer" class="nc-buy-btn">Open Product Page ↗</a>'
      : data.needsVisualMatch
        ? '<a href="' + escapeHtml(data.googleLensUrl || data.pictureSearchUrl || '#') + '" target="_blank" rel="noreferrer" class="nc-buy-btn">Google Lens ↗</a>'
        : hasCompletedMultiStoreCheck
          ? '<span class="nc-buy-btn" style="background:#D9EFE4;color:#174D3B;cursor:default;">Lowest Checked ✓</span>'
          : '<a href="' + escapeHtml(data.pictureSearchUrl || '#') + '" target="_blank" rel="noreferrer" class="nc-buy-btn">Check Web ↗</a>';

    const modalHeadline = data.hasCheaperElsewhere
      ? 'Same product cheaper at ' + escapeHtml(data.lowestStore)
      : data.needsVisualMatch
        ? 'Exact model name not listed on this page'
        : hasCompletedMultiStoreCheck
          ? 'Lowest verified price among checked stores'
          : 'Current price on ' + escapeHtml(data.product.siteName);

    const lowestSubtext = data.hasCheaperElsewhere
      ? 'Save ' + fmt(data.potentialSavings) + ' (' + data.savingsPercent + '%) vs ' + fmt(data.product.currentPrice) + ' here'
      : data.needsVisualMatch
        ? 'This site uses a generic title without a model name. Use Google Lens or Picture Search below to match the exact product by photo.'
        : hasCompletedMultiStoreCheck
          ? (data.sameOrHigherCount > 0
            ? 'Verified across ' + checkedStores.length + ' stores · Other verified listings are same or higher'
            : 'Verified across ' + checkedStores.length + ' stores · Lowest verified price on ' + escapeHtml(data.product.siteName))
          : data.webSearchRateLimited
            ? 'Live AI search quota temporarily reached — click Refresh Prices or use Picture Search below'
            : 'Checking other Indian stores — or click Refresh Prices below';

    const refThumbHtml = data.product.image
      ? '<img class="nc-ref-thumb" src="' + escapeHtml(data.product.image) + '" alt="Product photo" />'
      : '';

    const visualButtonsHtml =
      '<div class="nc-visual-row">' +
        '<a href="' + escapeHtml(data.pictureSearchUrl || '#') + '" target="_blank" rel="noreferrer" class="nc-visual-btn primary">Picture Search (AI + Web) ↗</a>' +
        (data.googleLensUrl
          ? '<a href="' + escapeHtml(data.googleLensUrl) + '" target="_blank" rel="noreferrer" class="nc-visual-btn secondary">Google Lens ↗</a>'
          : '') +
      '</div>';

    modalOverlay.innerHTML =
      '<div class="nc-modal-card">' +
        '<div class="nc-modal-header">' +
          '<div class="nc-modal-brand"><span class="nc-modal-brand-badge">₹</span><span>NetCheapest India</span></div>' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<button class="nc-modal-refresh-btn" id="nc-modal-refresh-btn" type="button">↻ Refresh Prices</button>' +
            '<button class="nc-modal-close-btn" id="nc-modal-close">&times;</button>' +
          '</div>' +
        '</div>' +
        '<div class="nc-ref-bar">' +
          refThumbHtml +
          '<div style="font-size:12px;color:#736982;min-width:0;">Reference product:<br/><strong style="color:#26212C;">' + escapeHtml(data.product.title.substring(0, 74)) + '</strong></div>' +
        '</div>' +
        '<div class="nc-deal-box">' +
          '<div>' +
            '<div class="nc-deal-label">' + modalHeadline + '</div>' +
            '<div class="nc-deal-price">' + fmt(data.lowestPrice) + '</div>' +
            '<div class="nc-deal-savings">' + escapeHtml(lowestSubtext) + '</div>' +
          '</div>' +
          '<div class="nc-btn-group">' +
            actionBtnHtml +
            '<button class="nc-notify-quick-btn" id="nc-modal-notify-btn">Notify Drop</button>' +
          '</div>' +
        '</div>' +
        '<div style="font-size:12px;font-weight:700;color:#6E647D;margin-bottom:8px;">Verified matched stores (' + displayStores.length + ') · Cheapest → Highest</div>' +
        '<div class="nc-store-list">' + storeRowsHtml + unavailableHtml + '</div>' +
        coverageNoteHtml +
        visualButtonsHtml +
      '</div>';

    document.body.appendChild(modalOverlay);

    document.getElementById('nc-modal-close').addEventListener('click', () => modalOverlay.remove());
    document.getElementById('nc-modal-notify-btn').addEventListener('click', () => createPriceDropWatch(data));
    const refreshBtn = document.getElementById('nc-modal-refresh-btn');
    if (refreshBtn && detectedProduct && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      refreshBtn.addEventListener('click', () => {
        refreshBtn.disabled = true;
        refreshBtn.textContent = 'Refreshing...';
        chrome.runtime.sendMessage({ action: 'REFRESH_COMPARE_PRODUCT', product: detectedProduct }, (resp) => {
          if (!chrome.runtime.lastError && resp && resp.comparison) {
            comparisonResult = resp.comparison;
            persistAndShowBadge(detectedProduct, comparisonResult);
            showComparisonModal(comparisonResult);
          } else {
            refreshBtn.disabled = false;
            refreshBtn.textContent = '↻ Refresh Prices';
          }
        });
      });
    }
    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) modalOverlay.remove();
    });
  }

  function createPriceDropWatch(data) {
    const targetPrice = Math.round(data.lowestPrice * 0.95);
    const tracker = {
      id: 'watch_' + Date.now(),
      title: data.product.title,
      currentPrice: data.product.currentPrice,
      lowestPrice: data.lowestPrice,
      lowestStore: data.lowestStore,
      targetPrice: targetPrice,
      image: data.product.image,
      siteId: data.product.siteId,
      siteName: data.product.siteName,
      url: data.lowestStoreUrl || data.product.url,
      createdAt: new Date().toLocaleDateString('en-IN'),
      alertTriggered: false
    };

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['priceTrackers'], (res) => {
        const list = res.priceTrackers || [];
        list.unshift(tracker);
        chrome.storage.local.set({ priceTrackers: list }, () => {
          showToast('Price drop alert saved for ' + window.NetCheapestEngine.formatINR(targetPrice) + '.');
        });
      });
    } else {
      showToast('Price drop alert saved for ' + window.NetCheapestEngine.formatINR(targetPrice) + '.');
    }
  }

  function showToast(msg) {
    const existing = document.querySelector('.nc-toast-alert');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.className = 'nc-toast-alert';
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3800);
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if (request && request.action === 'GET_PRODUCT_DETAILS') {
        const urlChanged = window.location.href !== lastAnalyzedUrl;
        if (!detectedProduct || urlChanged || request.forceRefresh) {
          const freshProduct =
            window.NetCheapestDetector && window.NetCheapestDetector.isShoppingSite()
              ? window.NetCheapestDetector.detectProduct()
              : null;
          if (!freshProduct || !freshProduct.title || freshProduct.currentPrice <= 0) {
            detectedProduct = null;
            comparisonResult = null;
            lastAnalyzedUrl = window.location.href;
            sendResponse({ product: null, comparison: null });
            return false;
          }
          detectedProduct = freshProduct;
          lastAnalyzedUrl = window.location.href;
          comparisonResult = window.NetCheapestEngine.compareProductPrices(freshProduct, {});
          persistAndShowBadge(freshProduct, comparisonResult);
          sendResponse({ product: detectedProduct, comparison: comparisonResult });
          return false;
        }
        sendResponse({ product: detectedProduct, comparison: comparisonResult });
        return false;
      }
      if (request && request.action === 'SYNC_COMPARISON' && request.comparison) {
        comparisonResult = request.comparison;
        if (request.comparison.product) {
          detectedProduct = request.comparison.product;
        }
        persistAndShowBadge(detectedProduct || request.comparison.product, comparisonResult);
        sendResponse({ ok: true });
        return false;
      }
      return false;
    });
  }

  let observedHref = window.location.href;
  setInterval(() => {
    if (window.location.href !== observedHref) {
      observedHref = window.location.href;
      setTimeout(() => runProductAnalysis(null, { includeLiveAi: false }), 1000);
    }
  }, 1500);

  function scheduleInitialDetection() {
    setTimeout(() => {
      runProductAnalysis((prod) => {
        // Retry once more for slower React/Next.js SPAs (DailyObjects, Zepto, Blinkit)
        if (!prod) {
          setTimeout(() => runProductAnalysis(null, { includeLiveAi: false }), 1800);
        }
      }, { includeLiveAi: false });
    }, 900);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    scheduleInitialDetection();
  } else {
    window.addEventListener('DOMContentLoaded', scheduleInitialDetection);
  }
})();
`;

const POPUP_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>NetCheapest India</title>
  <link rel="stylesheet" href="popup.css" />
</head>
<body>
  <div class="nc-popup">
    <header class="nc-header">
      <div class="nc-brand">
        <div class="nc-logo">₹</div>
        <div>
          <h1>NetCheapest</h1>
          <p id="nc-site-label">Checking active tab...</p>
        </div>
      </div>
      <div class="nc-tabs" role="tablist">
        <button class="nc-tab active" data-tab="prices">Prices</button>
        <button class="nc-tab" data-tab="history">History</button>
        <button class="nc-tab" data-tab="alerts">Alerts</button>
      </div>
    </header>

    <main id="nc-tab-prices" class="nc-panel active">
      <div class="nc-ref-card">
        <img id="nc-ref-thumb" class="nc-ref-thumb" alt="Product preview" hidden />
        <div id="nc-product-title" class="nc-product-title">Reading product from current tab...</div>
      </div>
      <div class="nc-deal-banner">
        <div>
          <div id="nc-deal-label" class="nc-deal-label">Checking Indian stores...</div>
          <div id="nc-deal-price" class="nc-deal-price">—</div>
          <div id="nc-deal-sub" class="nc-deal-sub">Comparing live selling prices across Indian stores...</div>
        </div>
        <a id="nc-buy-link" href="#" target="_blank" rel="noreferrer" class="nc-primary-btn">Open Deal</a>
      </div>

      <div class="nc-visual-actions">
        <a id="nc-pic-search-link" href="#" target="_blank" rel="noreferrer" class="nc-lavender-btn">Picture Search ↗</a>
        <a id="nc-lens-link" href="#" target="_blank" rel="noreferrer" class="nc-sky-btn" hidden>Lens ↗</a>
        <button id="nc-refresh-btn" type="button" class="nc-refresh-btn" title="Re-check live prices across all stores">↻ Refresh Prices</button>
      </div>

      <div id="nc-store-list" class="nc-store-list"></div>

      <button id="nc-save-alert-btn" type="button" class="nc-peach-btn">Set 5% Price Drop Alert</button>
    </main>

    <main id="nc-tab-history" class="nc-panel">
      <div class="nc-section-caption">6-Month INR Price Curve</div>
      <div id="nc-chart-box" class="nc-chart-box"></div>
      <div class="nc-stats-row">
        <div class="nc-stat mint"><span>All-time low</span><strong id="nc-low-val">₹0</strong></div>
        <div class="nc-stat peach"><span>All-time high</span><strong id="nc-high-val">₹0</strong></div>
      </div>
    </main>

    <main id="nc-tab-alerts" class="nc-panel">
      <div class="nc-selected-alert-card">
        <div class="nc-section-caption">Selected Product for Price Drop Alert</div>
        <div class="nc-ref-card" style="padding:7px 9px;">
          <img id="nc-alert-thumb" class="nc-ref-thumb" alt="Selected product" hidden />
          <div style="min-width:0;flex:1;">
            <div id="nc-alert-product-title" class="nc-product-title">Open a product page to select it for price drop alerts.</div>
            <div id="nc-alert-product-meta" class="nc-store-meta">Current price will appear here automatically.</div>
          </div>
        </div>
        <div class="nc-target-row">
          <label for="nc-target-input" class="nc-target-label">Target ₹</label>
          <input id="nc-target-input" type="number" min="1" step="1" placeholder="Target price" />
          <button id="nc-alert-save-btn" type="button" class="nc-target-save-btn">Save Alert</button>
        </div>
      </div>

      <div class="nc-pref-list">
        <label class="nc-pref-row">
          <span>Auto-show floating badge</span>
          <input id="nc-pref-badge" type="checkbox" checked />
        </label>
        <label class="nc-pref-row">
          <span>Notify on target price drop</span>
          <input id="nc-pref-notify" type="checkbox" checked />
        </label>
      </div>
      <div class="nc-alerts-head">
        <span>Saved Watchlist</span>
        <button id="nc-check-now-btn" type="button" class="nc-link-btn">Check now</button>
      </div>
      <div id="nc-watchlist" class="nc-watchlist"></div>
    </main>

    <div id="nc-toast" class="nc-toast" hidden></div>
  </div>

  <script src="../utils/comparisonEngine.js"></script>
  <script src="popup.js"></script>
</body>
</html>
`;

const POPUP_CSS = `* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 396px;
  min-height: 520px;
  background: #FAF8F6;
  color: #26212C;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
.nc-popup {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.nc-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: #FFFFFF;
  border: 1px solid #EAE4EC;
  border-radius: 16px;
  padding: 10px 12px;
}
.nc-brand { display: flex; align-items: center; gap: 10px; }
.nc-logo {
  width: 34px; height: 34px;
  border-radius: 11px;
  background: linear-gradient(135deg, #DDF2E8, #E7DFF7);
  color: #1A5943;
  font-weight: 800; font-size: 18px;
  display: flex; align-items: center; justify-content: center;
}
.nc-brand h1 { font-size: 14px; font-weight: 800; color: #26212C; }
.nc-brand p { font-size: 11px; color: #756B84; }
.nc-tabs {
  display: flex; gap: 3px;
  background: #F2EEF7;
  padding: 3px;
  border-radius: 10px;
}
.nc-tab {
  border: none; background: transparent;
  padding: 5px 9px; border-radius: 7px;
  font-size: 11px; font-weight: 700; color: #6A607A;
  cursor: pointer;
}
.nc-tab.active {
  background: #FFFFFF; color: #26212C;
  box-shadow: 0 2px 6px rgba(64, 48, 79, 0.08);
}
.nc-selected-alert-card {
  background: #FAF8FB;
  border: 1px solid #EAE2F3;
  border-radius: 14px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.nc-target-row {
  display: flex;
  align-items: center;
  gap: 6px;
  background: #FFFFFF;
  border: 1px solid #EAE4EC;
  border-radius: 11px;
  padding: 5px 6px 5px 10px;
}
.nc-target-label {
  font-size: 11px;
  font-weight: 700;
  color: #5A4C73;
  white-space: nowrap;
}
.nc-target-row input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  font-size: 12px;
  font-weight: 700;
  color: #26212C;
  outline: none;
}
.nc-target-save-btn {
  border: none;
  background: #2E7D63;
  color: #FFFFFF;
  padding: 6px 11px;
  border-radius: 9px;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
}
.nc-panel { display: none; flex-direction: column; gap: 10px; }
.nc-panel.active { display: flex; }
.nc-ref-card {
  display: flex; align-items: center; gap: 10px;
  background: #FFFFFF; border: 1px solid #EFEAF3; border-radius: 13px; padding: 8px 10px;
}
.nc-ref-thumb {
  width: 42px; height: 50px; border-radius: 8px; object-fit: cover;
  border: 1px solid #EAE4EC; background: #FAF8FB; flex-shrink: 0;
}
.nc-product-title {
  font-size: 12px; font-weight: 700; color: #26212C;
  line-height: 1.35;
}
.nc-deal-banner {
  background: #EAF7F1;
  border: 1px solid #CCEAD9;
  border-radius: 16px;
  padding: 13px;
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
}
.nc-deal-label { font-size: 11px; font-weight: 700; color: #1E6049; }
.nc-deal-price { font-size: 23px; font-weight: 800; color: #154534; font-variant-numeric: tabular-nums; margin: 2px 0; }
.nc-deal-sub { font-size: 11px; color: #2B6B54; line-height: 1.35; }
.nc-primary-btn {
  background: #2E7D63; color: #FFFFFF; text-decoration: none;
  padding: 8px 12px; border-radius: 11px; font-size: 11px; font-weight: 700; white-space: nowrap;
}
.nc-primary-btn.muted {
  background: #D7EFE3; color: #174D3B; pointer-events: none;
}
.nc-visual-actions { display: flex; gap: 7px; }
.nc-lavender-btn {
  flex: 1; text-align: center; text-decoration: none;
  background: #F3EFFB; border: 1px solid #DFD5F2; color: #453563;
  padding: 8px 10px; border-radius: 11px; font-size: 11px; font-weight: 700;
}
.nc-sky-btn {
  text-align: center; text-decoration: none;
  background: #EDF4FC; border: 1px solid #D1E3F7; color: #214E7A;
  padding: 8px 10px; border-radius: 11px; font-size: 11px; font-weight: 700; white-space: nowrap;
}
.nc-refresh-btn {
  text-align: center;
  background: #FFFFFF; border: 1px solid #DDD4EC; color: #3F3356;
  padding: 8px 10px; border-radius: 11px; font-size: 11px; font-weight: 700;
  cursor: pointer; white-space: nowrap;
}
.nc-refresh-btn:hover { background: #F5F1FA; }
.nc-refresh-btn:disabled { opacity: 0.6; cursor: wait; }
.nc-coverage-bar {
  font-size: 10.5px; color: #6E647D; line-height: 1.4;
  background: #F6F3F9; border: 1px solid #EBE4F2; border-radius: 10px; padding: 7px 9px;
}
.nc-store-list { display: flex; flex-direction: column; gap: 7px; }
.nc-store-item {
  background: #FFFFFF; border: 1px solid #EFEAF3; border-radius: 12px;
  padding: 10px 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  text-decoration: none; color: inherit;
}
.nc-store-item.lowest { background: #F3FBF7; border-color: #CBEBD9; }
.nc-store-item.unavailable { background: #FAF8FB; opacity: 0.8; }
.nc-store-name { font-size: 12px; font-weight: 700; color: #26212C; }
.nc-store-meta { font-size: 11px; color: #756B84; margin-top: 2px; }
.nc-store-price { font-size: 14px; font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; }
.nc-rel-chip {
  display: inline-block; margin-left: 5px; padding: 1px 6px; border-radius: 6px;
  font-size: 10px; font-weight: 700;
}
.nc-rel-chip.lower { background: #EAF7F1; color: #174D3B; }
.nc-rel-chip.same { background: #F3EFFB; color: #453563; }
.nc-rel-chip.higher { background: #FDF0EC; color: #7C3A32; }
.nc-rel-chip.current { background: #F4F1F8; color: #5A4C73; }
.nc-rel-chip.unavailable { background: #FDF0EC; color: #8A443A; }
.nc-peach-btn {
  width: 100%; border: 1px solid #F2D8CF; background: #FDF0EC; color: #8A443A;
  padding: 10px; border-radius: 12px; font-size: 12px; font-weight: 700; cursor: pointer;
}
.nc-section-caption { font-size: 12px; font-weight: 700; color: #5A4C73; }
.nc-chart-box {
  background: #F6F2FA; border: 1px solid #EAE2F3; border-radius: 16px; padding: 12px;
}
.nc-stats-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.nc-stat { border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; }
.nc-stat.mint { background: #EAF7F1; color: #174D3B; }
.nc-stat.peach { background: #FDF0EC; color: #612C24; }
.nc-stat span { font-size: 11px; opacity: 0.85; }
.nc-stat strong { font-size: 15px; font-variant-numeric: tabular-nums; }
.nc-pref-list { display: flex; flex-direction: column; gap: 6px; }
.nc-pref-row {
  background: #FFFFFF; border: 1px solid #EFEAF3; border-radius: 12px;
  padding: 9px 12px; display: flex; align-items: center; justify-content: space-between;
  font-size: 12px; color: #3F374A; cursor: pointer;
}
.nc-pref-row input { accent-color: #2E7D63; width: 15px; height: 15px; }
.nc-alerts-head {
  display: flex; align-items: center; justify-content: space-between;
  font-size: 12px; font-weight: 700; color: #26212C; margin-top: 4px;
}
.nc-link-btn {
  border: none; background: transparent; color: #2E7D63;
  font-size: 11px; font-weight: 700; cursor: pointer; text-decoration: underline;
}
.nc-watchlist { display: flex; flex-direction: column; gap: 7px; max-height: 220px; overflow-y: auto; }
.nc-watch-row {
  background: #FFFFFF; border: 1px solid #EFEAF3; border-radius: 12px;
  padding: 9px 11px; display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
.nc-watch-title { font-size: 12px; font-weight: 700; color: #26212C; }
.nc-watch-sub { font-size: 11px; color: #756B84; font-variant-numeric: tabular-nums; }
.nc-remove-btn {
  border: none; background: #FDF0EC; color: #8A443A;
  padding: 5px 8px; border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer;
}
.nc-toast {
  background: #EAF7F1; border: 1px solid #BFE4D1; color: #174D3B;
  border-radius: 12px; padding: 9px 12px; font-size: 11px; font-weight: 700;
}
`;

const POPUP_JS = `/**
 * NetCheapest India Popup Controller (v2.0.0)
 *  - Shows ONLY verified exact-model matches for the product you opened.
 *  - Displays each matched product's real listing title so you can verify before clicking.
 *  - If a page uses a generic title without a model name, prompts Google Lens / Picture Search instead of showing a different product.
 */
(function () {
  let activeComparison = null;
  let activeProduct = null;
  let activeTabId = null;
  const fmt = window.NetCheapestEngine.formatINR;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(text) {
    const el = document.getElementById('nc-toast');
    el.textContent = text;
    el.hidden = false;
    setTimeout(() => { el.hidden = true; }, 3400);
  }

  function updateSelectedAlertSection(comp) {
    const alertTitle = document.getElementById('nc-alert-product-title');
    const alertMeta = document.getElementById('nc-alert-product-meta');
    const alertThumb = document.getElementById('nc-alert-thumb');
    const targetInput = document.getElementById('nc-target-input');
    if (!alertTitle || !alertMeta || !targetInput) return;

    if (!comp || !comp.product || !comp.lowestPrice) {
      alertTitle.textContent = 'Open a product page to select it for price drop alerts.';
      alertMeta.textContent = 'Current price will appear here automatically.';
      if (alertThumb) alertThumb.hidden = true;
      targetInput.value = '';
      return;
    }

    alertTitle.textContent = comp.product.title;
    alertMeta.textContent =
      comp.product.siteName + ' · Current ' + fmt(comp.product.currentPrice) +
      (comp.hasCheaperElsewhere ? ' · Best ' + fmt(comp.lowestPrice) + ' (' + comp.lowestStore + ')' : '');
    if (alertThumb) {
      if (comp.product.image && /^https?:\\/\\//i.test(comp.product.image)) {
        alertThumb.src = comp.product.image;
        alertThumb.hidden = false;
      } else {
        alertThumb.hidden = true;
      }
    }
    targetInput.value = String(Math.max(1, Math.round(comp.lowestPrice * 0.95)));
  }

  function showEmptyState(title, subtitle) {
    activeComparison = null;
    document.getElementById('nc-site-label').textContent = 'Open a product page';
    document.getElementById('nc-product-title').textContent = title;
    document.getElementById('nc-deal-label').textContent = 'No individual product opened';
    document.getElementById('nc-deal-price').textContent = '—';
    document.getElementById('nc-deal-sub').textContent = subtitle;
    const buyLink = document.getElementById('nc-buy-link');
    buyLink.href = '#';
    buyLink.textContent = 'Waiting';
    buyLink.classList.add('muted');
    document.getElementById('nc-store-list').innerHTML = '';
    updateSelectedAlertSection(null);
  }

  function renderComparison(comp, renderOpts) {
    const opts = renderOpts || {};
    const isScanning = Boolean(opts.isScanning);
    if (!comp || !comp.lowestPrice) {
      showEmptyState(
        'No exact matching listing found',
        'Open a specific product page on any Indian shopping website to compare prices.'
      );
      return;
    }

    activeComparison = comp;
    document.getElementById('nc-site-label').textContent = 'Viewing on ' + comp.product.siteName;
    document.getElementById('nc-product-title').textContent = comp.product.title;

    const thumbEl = document.getElementById('nc-ref-thumb');
    if (thumbEl) {
      if (comp.product.image && /^https?:\\/\\//i.test(comp.product.image)) {
        thumbEl.src = comp.product.image;
        thumbEl.hidden = false;
      } else {
        thumbEl.hidden = true;
      }
    }

    const picSearchLink = document.getElementById('nc-pic-search-link');
    if (picSearchLink) {
      picSearchLink.href = comp.pictureSearchUrl || '#';
    }
    const lensLink = document.getElementById('nc-lens-link');
    if (lensLink) {
      if (comp.googleLensUrl) {
        lensLink.href = comp.googleLensUrl;
        lensLink.hidden = false;
      } else {
        lensLink.hidden = true;
      }
    }

    const buyLink = document.getElementById('nc-buy-link');
    const checkedStores = Array.isArray(comp.checkedStores) ? comp.checkedStores : (comp.stores || []).map((s) => s.storeName);
    const failedStores = Array.isArray(comp.failedStores) ? comp.failedStores : [];
    const unverifiedOffers = Array.isArray(comp.unverifiedOffers) ? comp.unverifiedOffers : [];
    const unavailableStores = Array.isArray(comp.unavailableStores) ? comp.unavailableStores : [];
    const hasCompletedMultiStoreCheck = !isScanning && Boolean(comp.webSearchSuccess) && checkedStores.length >= 2;

    if (comp.hasCheaperElsewhere) {
      document.getElementById('nc-deal-label').textContent =
        'Same product cheaper at ' + comp.lowestStore;
      document.getElementById('nc-deal-price').textContent = fmt(comp.lowestPrice);
      document.getElementById('nc-deal-sub').textContent =
        'Save ' + fmt(comp.potentialSavings) + ' (' + comp.savingsPercent + '%) vs ' + fmt(comp.product.currentPrice) + ' here';
      buyLink.href = comp.lowestStoreUrl;
      buyLink.textContent = 'Open Cheaper ↗';
      buyLink.classList.remove('muted');
    } else if (isScanning) {
      document.getElementById('nc-deal-label').textContent =
        'Checking other Indian stores...';
      document.getElementById('nc-deal-price').textContent = fmt(comp.lowestPrice);
      document.getElementById('nc-deal-sub').textContent =
        'Verifying live selling prices across Indian stores...';
      buyLink.href = comp.product.url || '#';
      buyLink.textContent = 'Scanning...';
      buyLink.classList.add('muted');
    } else if (comp.needsVisualMatch) {
      document.getElementById('nc-deal-label').textContent =
        'Generic title — match exact photo';
      document.getElementById('nc-deal-price').textContent = fmt(comp.lowestPrice);
      document.getElementById('nc-deal-sub').textContent =
        'This listing does not show a specific model name. Use Picture Search or Google Lens below to find the exact same product.';
      buyLink.href = comp.pictureSearchUrl || comp.googleLensUrl || '#';
      buyLink.textContent = 'Picture Search ↗';
      buyLink.classList.remove('muted');
    } else if (hasCompletedMultiStoreCheck) {
      document.getElementById('nc-deal-label').textContent =
        'Lowest verified price among checked stores';
      document.getElementById('nc-deal-price').textContent = fmt(comp.lowestPrice);
      document.getElementById('nc-deal-sub').textContent =
        comp.sameOrHigherCount > 0
          ? 'Checked ' + checkedStores.length + ' stores · Matched listing(s) below are the same or higher price'
          : 'Checked ' + checkedStores.length + ' stores · Lowest verified price on ' + comp.product.siteName;
      buyLink.href = comp.product.url || '#';
      buyLink.textContent = 'Lowest Checked ✓';
      buyLink.classList.add('muted');
    } else {
      document.getElementById('nc-deal-label').textContent =
        'Current price on ' + comp.product.siteName;
      document.getElementById('nc-deal-price').textContent = fmt(comp.lowestPrice);
      document.getElementById('nc-deal-sub').textContent = comp.webSearchRateLimited
        ? 'Live search quota temporarily reached — click Refresh Prices or use Picture Search below'
        : 'Some stores could not be accessed — click Refresh Prices to retry or use Picture Search below';
      buyLink.href = comp.pictureSearchUrl || '#';
      buyLink.textContent = 'Check Web ↗';
      buyLink.classList.remove('muted');
    }

    const rowsToDisplay = comp.stores || [];
    const list = document.getElementById('nc-store-list');
    const listHeader =
      rowsToDisplay.length > 0
        ? '<div style="font-size:11px;font-weight:700;color:#6E647D;margin:2px 2px 6px;display:flex;justify-content:space-between;"><span>Verified offers (' + rowsToDisplay.length + ' ' + (rowsToDisplay.length === 1 ? 'site' : 'sites') + ')</span><span>Cheapest → Highest</span></div>'
        : '';
    const verifiedRowsHtml = rowsToDisplay
      .map((s) => {
        const isLowest = s.price === comp.lowestPrice;
        const relClass = s.priceRelation || (s.source === 'current' ? 'current' : 'same');
        const relText = s.relationLabel || (s.source === 'current' ? 'Current page' : 'Verified match');
        const cleanMatchedName = s.matchedTitle ? String(s.matchedTitle).trim() : '';
        const metaParts = [];
        if (s.extraVsCheapestLabel) metaParts.push(s.extraVsCheapestLabel);
        if (s.source === 'current') {
          if (!s.extraVsCheapestLabel) metaParts.push('Current opened page');
        } else if (cleanMatchedName) {
          metaParts.push(cleanMatchedName.length > 48 ? cleanMatchedName.substring(0, 48) + '…' : cleanMatchedName);
        } else {
          metaParts.push('Direct product page');
        }
        return (
          '<a class="nc-store-item ' + (isLowest ? 'lowest' : '') + '" href="' + escapeHtml(s.url) + '" target="_blank" rel="noreferrer">' +
            '<div style="min-width:0;">' +
              '<div class="nc-store-name">' + escapeHtml(s.storeName) + '<span class="nc-rel-chip ' + escapeHtml(relClass) + '">' + escapeHtml(relText) + '</span></div>' +
              '<div class="nc-store-meta">' + escapeHtml(metaParts.join(' · ')) + '</div>' +
            '</div>' +
            '<div class="nc-store-price">' + fmt(s.price) + '</div>' +
          '</a>'
        );
      })
      .join('');

    const unverifiedHtml = unverifiedOffers.length > 0
      ? '<div style="font-size:10.5px;font-weight:700;color:#8A443A;margin:6px 2px 2px;">Unverified listings (excluded from lowest price)</div>' +
        unverifiedOffers
          .map((u) => (
            '<div class="nc-store-item unavailable">' +
              '<div style="min-width:0;">' +
                '<div class="nc-store-name">' + escapeHtml(u.storeName) + '<span class="nc-rel-chip unavailable">Unverified</span></div>' +
                '<div class="nc-store-meta">' + escapeHtml((u.reason || 'Could not be independently verified').substring(0, 52)) + '</div>' +
              '</div>' +
              '<div class="nc-store-price" style="font-size:11px;color:#8A443A;">—</div>' +
            '</div>'
          ))
          .join('')
      : '';

    const unavailableHtml = unavailableStores.length > 0
      ? '<div style="font-size:10.5px;font-weight:700;color:#756B84;margin:6px 2px 2px;">Unavailable listings</div>' +
        unavailableStores
          .map((u) => (
            '<a class="nc-store-item unavailable" href="' + escapeHtml(u.url || '#') + '" target="_blank" rel="noreferrer">' +
              '<div style="min-width:0;">' +
                '<div class="nc-store-name">' + escapeHtml(u.storeName) + '<span class="nc-rel-chip unavailable">' + escapeHtml(u.reason || 'Price unavailable') + '</span></div>' +
                '<div class="nc-store-meta">' + escapeHtml((u.matchedTitle || 'Listing found without verified selling price').substring(0, 48)) + '</div>' +
              '</div>' +
              '<div class="nc-store-price" style="font-size:11px;color:#8A443A;">—</div>' +
            '</a>'
          ))
          .join('')
      : '';

    list.innerHTML = listHeader + verifiedRowsHtml + unverifiedHtml + unavailableHtml;

    renderHistoryChart(comp);
    updateSelectedAlertSection(comp);
  }

  function renderHistoryChart(comp) {
    const box = document.getElementById('nc-chart-box');
    document.getElementById('nc-low-val').textContent = fmt(comp.allTimeLow);
    document.getElementById('nc-high-val').textContent = fmt(comp.allTimeHigh);

    if (!comp.history || comp.history.length < 2) {
      const count = comp.history ? comp.history.length : 0;
      box.innerHTML = count === 1
        ? '<p style="font-size:11px;color:#5D536B;">1 genuine price snapshot recorded (' + fmt(comp.history[0].price) + '). Trend curve appears automatically once 2+ verified checks are recorded.</p>'
        : '<p style="font-size:11px;color:#756B84;">Genuine price history builds automatically across verified checks.</p>';
      return;
    }

    const w = 320, h = 128, padX = 20, padY = 18;
    const vals = comp.history.map((p) => p.price);
    const min = Math.min.apply(null, vals) * 0.96;
    const max = Math.max.apply(null, vals) * 1.03;
    const range = Math.max(1, max - min);

    const pts = comp.history.map((pt, idx) => ({
      x: padX + (idx / Math.max(1, comp.history.length - 1)) * (w - padX * 2),
      y: h - padY - ((pt.price - min) / range) * (h - padY * 2),
      month: pt.month
    }));

    const line = pts.map((p, i) => (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' ');
    const dots = pts
      .map((p) => '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3.6" fill="#FFFFFF" stroke="#6C569B" stroke-width="2" />' +
        '<text x="' + p.x.toFixed(1) + '" y="' + (h - 2) + '" text-anchor="middle" fill="#746A82" font-size="10">' + escapeHtml(p.month) + '</text>')
      .join('');

    box.innerHTML =
      '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="128">' +
        '<path d="' + line + '" fill="none" stroke="#6C569B" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />' +
        dots +
      '</svg>';
  }

  function renderWatchlist(trackers) {
    const container = document.getElementById('nc-watchlist');
    if (!trackers || !trackers.length) {
      container.innerHTML = '<div class="nc-watch-row"><span class="nc-watch-sub">No price alerts saved yet.</span></div>';
      return;
    }
    container.innerHTML = trackers
      .map((t) =>
        '<div class="nc-watch-row">' +
          '<div>' +
            '<div class="nc-watch-title">' + escapeHtml(t.title.substring(0, 34)) + '</div>' +
            '<div class="nc-watch-sub">Target ' + fmt(t.targetPrice) + ' · Lowest ' + fmt(t.lowestPrice || t.currentPrice) + '</div>' +
          '</div>' +
          '<button class="nc-remove-btn" data-remove-id="' + escapeHtml(t.id) + '">Remove</button>' +
        '</div>'
      )
      .join('');

    container.querySelectorAll('[data-remove-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-remove-id');
        chrome.storage.local.get(['priceTrackers'], (res) => {
          const next = (res.priceTrackers || []).filter((i) => i.id !== id);
          chrome.storage.local.set({ priceTrackers: next }, () => renderWatchlist(next));
        });
      });
    });
  }

  function savePriceDropAlert(customTarget) {
    if (!activeComparison) {
      showToast('Open a product page first.');
      return;
    }
    const parsedTarget = Math.round(Number(customTarget) || 0);
    const target = parsedTarget > 0 ? parsedTarget : Math.round(activeComparison.lowestPrice * 0.95);
    const tracker = {
      id: 'watch_' + Date.now(),
      title: activeComparison.product.title,
      currentPrice: activeComparison.product.currentPrice,
      lowestPrice: activeComparison.lowestPrice,
      lowestStore: activeComparison.lowestStore,
      targetPrice: target,
      siteId: activeComparison.product.siteId,
      siteName: activeComparison.product.siteName,
      url: activeComparison.lowestStoreUrl || activeComparison.product.url,
      createdAt: new Date().toLocaleDateString('en-IN'),
      alertTriggered: false
    };

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['priceTrackers'], (res) => {
        const list = [tracker, ...(res.priceTrackers || [])];
        chrome.storage.local.set({ priceTrackers: list }, () => {
          renderWatchlist(list);
          showToast('Alert saved for ' + fmt(target));
        });
      });
    } else {
      showToast('Alert saved for ' + fmt(target));
    }
  }

  function syncBadgeToTab(tabId, comp) {
    if (!tabId || !comp || typeof chrome === 'undefined' || !chrome.tabs) return;
    try {
      chrome.tabs.sendMessage(tabId, { action: 'SYNC_COMPARISON', comparison: comp }, () => {
        void chrome.runtime.lastError;
      });
    } catch (e) {
      // Ignore tab sync errors
    }
  }

  function queryActiveTab() {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      showEmptyState('Open a product page', 'Load this extension in Chrome to compare prices on Indian retail sites.');
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || !tab.id || !tab.url || !/^https?:\\/\\//i.test(tab.url)) {
        showEmptyState('Open a product page first', 'Visit a specific product page on any Indian shopping website.');
        return;
      }

      const requestFromContent = (allowInjectRetry) => {
        chrome.tabs.sendMessage(tab.id, { action: 'GET_PRODUCT_DETAILS', includeLiveAi: true }, (response) => {
          if (chrome.runtime.lastError) {
            if (allowInjectRetry && chrome.scripting && chrome.scripting.executeScript) {
              chrome.scripting.executeScript(
                {
                  target: { tabId: tab.id },
                  files: ['utils/detector.js', 'utils/comparisonEngine.js', 'content.js']
                },
                () => {
                  if (chrome.runtime.lastError) {
                    showEmptyState('Not a supported shopping site', 'Open a product page on any Indian shopping website.');
                  } else {
                    setTimeout(() => requestFromContent(false), 350);
                  }
                }
              );
              return;
            }
            showEmptyState('Refresh this product tab once', 'Reload the product page and click NetCheapest again.');
            return;
          }

          if (response && response.product && response.comparison) {
            activeProduct = response.product;
            activeTabId = tab.id;

            // 1. Render detected product in scanning state (NEVER declare current site cheapest before checks complete!)
            renderComparison(response.comparison, { isScanning: true });

            // 2. Run fast direct-browser store checks + canonical sync right away
            if (chrome.runtime && chrome.runtime.sendMessage) {
              chrome.runtime.sendMessage(
                { action: 'FAST_COMPARE_PRODUCT', product: response.product },
                (fastResp) => {
                  const bestSoFar =
                    !chrome.runtime.lastError && fastResp && fastResp.comparison
                      ? fastResp.comparison
                      : response.comparison;
                  renderComparison(bestSoFar, { isScanning: !bestSoFar.hasCheaperElsewhere && !(bestSoFar.liveCount > 0) });
                  syncBadgeToTab(tab.id, bestSoFar);

                  // 3. Upgrade with full canonical + visual comparison
                  chrome.runtime.sendMessage(
                    { action: 'LIVE_COMPARE_PRODUCT', product: response.product },
                    (liveResp) => {
                      if (!chrome.runtime.lastError && liveResp && liveResp.comparison) {
                        const upgraded = liveResp.comparison;
                        if (
                          upgraded.hasCheaperElsewhere ||
                          (upgraded.stores && upgraded.stores.length >= ((bestSoFar.stores && bestSoFar.stores.length) || 0)) ||
                          upgraded.webSearchSuccess
                        ) {
                          renderComparison(upgraded, { isScanning: false });
                          syncBadgeToTab(tab.id, upgraded);
                        } else {
                          renderComparison(bestSoFar, { isScanning: false });
                        }
                      } else {
                        renderComparison(bestSoFar, { isScanning: false });
                      }
                    }
                  );
                }
              );
            }
          } else {
            showEmptyState(
              'Open an individual product page',
              'Click into a specific product page to check if it is cheaper elsewhere.'
            );
          }
        });
      };

      requestFromContent(true);
    });
  }

  document.querySelectorAll('.nc-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nc-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.nc-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('nc-tab-' + btn.dataset.tab).classList.add('active');
    });
  });

  const refreshPricesBtn = document.getElementById('nc-refresh-btn');
  if (refreshPricesBtn) {
    refreshPricesBtn.addEventListener('click', () => {
      if (!activeProduct || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
        showToast('Open a product page first.');
        return;
      }
      refreshPricesBtn.disabled = true;
      refreshPricesBtn.textContent = 'Refreshing...';
      if (activeComparison) {
        renderComparison(activeComparison, { isScanning: true });
      }
      chrome.runtime.sendMessage(
        { action: 'REFRESH_COMPARE_PRODUCT', product: activeProduct },
        (resp) => {
          refreshPricesBtn.disabled = false;
          refreshPricesBtn.textContent = '↻ Refresh Prices';
          if (!chrome.runtime.lastError && resp && resp.comparison) {
            renderComparison(resp.comparison, { isScanning: false });
            syncBadgeToTab(activeTabId, resp.comparison);
            showToast('Live prices refreshed across Indian stores.');
          } else {
            if (activeComparison) renderComparison(activeComparison, { isScanning: false });
            showToast('Could not refresh right now. Please try again.');
          }
        }
      );
    });
  }

  document.getElementById('nc-save-alert-btn').addEventListener('click', () => {
    savePriceDropAlert(0);
  });

  const picSearchBtn = document.getElementById('nc-pic-search-link');
  if (picSearchBtn) {
    picSearchBtn.addEventListener('click', (e) => {
      const fallbackUrl = '__NETCHEAPEST_APP_ORIGIN__/#visual-search';
      const targetUrl =
        picSearchBtn.href && /^https?:\\/\\//i.test(picSearchBtn.href)
          ? picSearchBtn.href
          : fallbackUrl;
      if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
        e.preventDefault();
        chrome.tabs.create({ url: targetUrl });
      }
    });
  }

  const lensBtn = document.getElementById('nc-lens-link');
  if (lensBtn) {
    lensBtn.addEventListener('click', (e) => {
      if (
        lensBtn.href &&
        /^https?:\\/\\//i.test(lensBtn.href) &&
        typeof chrome !== 'undefined' &&
        chrome.tabs &&
        chrome.tabs.create
      ) {
        e.preventDefault();
        chrome.tabs.create({ url: lensBtn.href });
      }
    });
  }

  const buyBtn = document.getElementById('nc-buy-link');
  if (buyBtn) {
    buyBtn.addEventListener('click', (e) => {
      if (
        buyBtn.href &&
        /^https?:\\/\\//i.test(buyBtn.href) &&
        typeof chrome !== 'undefined' &&
        chrome.tabs &&
        chrome.tabs.create
      ) {
        e.preventDefault();
        chrome.tabs.create({ url: buyBtn.href });
      }
    });
  }

  const alertSaveBtn = document.getElementById('nc-alert-save-btn');
  if (alertSaveBtn) {
    alertSaveBtn.addEventListener('click', () => {
      const targetInput = document.getElementById('nc-target-input');
      savePriceDropAlert(targetInput ? targetInput.value : 0);
    });
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(['priceTrackers', 'settings'], (res) => {
      renderWatchlist(res.priceTrackers || []);

      const badgeBox = document.getElementById('nc-pref-badge');
      const notifyBox = document.getElementById('nc-pref-notify');
      if (res.settings) {
        badgeBox.checked = res.settings.autoShowBadge !== false;
        notifyBox.checked = res.settings.notifyPriceDrop !== false;
      }

      const saveSettings = () => {
        chrome.storage.local.set({
          settings: {
            autoShowBadge: badgeBox.checked,
            notifyPriceDrop: notifyBox.checked,
            currency: 'INR'
          }
        });
      };
      badgeBox.addEventListener('change', saveSettings);
      notifyBox.addEventListener('change', saveSettings);
    });

    document.getElementById('nc-check-now-btn').addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: 'CHECK_WATCHLIST_NOW' }, (resp) => {
        if (!chrome.runtime.lastError && resp && resp.trackers) {
          renderWatchlist(resp.trackers);
        }
        showToast('Watchlist checked across Indian stores.');
      });
    });
  }

  queryActiveTab();
})();
`;

const DEFAULT_APP_ORIGIN = 'http://localhost:3000';

function resolveLiveAppOrigin() {
  if (
    typeof window !== 'undefined' &&
    window.location &&
    /^https?:\/\//i.test(window.location.origin)
  ) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return DEFAULT_APP_ORIGIN;
}

function hydrateOrigin(content, origin) {
  return String(content).replace(/__NETCHEAPEST_APP_ORIGIN__/g, origin);
}

export const EXTENSION_FILES = [
  {
    path: 'manifest.json',
    label: 'manifest.json',
    summary: 'Manifest V3 (v2.7.1) with universal HTTPS support across Indian shopping websites',
    language: 'json',
    content: hydrateOrigin(MANIFEST_JSON, DEFAULT_APP_ORIGIN),
  },
  {
    path: 'popup/popup.html',
    label: 'popup/popup.html',
    summary: 'Toolbar popup with reference thumbnail, Refresh Prices & Picture Search',
    language: 'html',
    content: hydrateOrigin(POPUP_HTML, DEFAULT_APP_ORIGIN),
  },
  {
    path: 'popup/popup.css',
    label: 'popup/popup.css',
    summary: 'Clean styling for verified prices and unavailable listings',
    language: 'css',
    content: hydrateOrigin(POPUP_CSS, DEFAULT_APP_ORIGIN),
  },
  {
    path: 'popup/popup.js',
    label: 'popup/popup.js',
    summary: 'Canonical-synced popup (v2.7.1) with Refresh Prices and live comparison',
    language: 'js',
    content: hydrateOrigin(POPUP_JS, DEFAULT_APP_ORIGIN),
  },
  {
    path: 'content.css',
    label: 'content.css',
    summary: 'Styles for the on-page floating badge, reference-photo modal & refresh action',
    language: 'css',
    content: hydrateOrigin(CONTENT_CSS, DEFAULT_APP_ORIGIN),
  },
  {
    path: 'content.js',
    label: 'content.js',
    summary: 'Universal product-page script synchronized with canonical backend & Refresh Prices',
    language: 'js',
    content: hydrateOrigin(CONTENT_JS, DEFAULT_APP_ORIGIN),
  },
  {
    path: 'background.js',
    label: 'background.js',
    summary: 'v2.7.1 Service worker with multi-store adapters, CLIP visual guard & canonical sync',
    language: 'js',
    content: hydrateOrigin(BACKGROUND_JS, DEFAULT_APP_ORIGIN),
  },
  {
    path: 'utils/detector.js',
    label: 'utils/detector.js',
    summary: 'Universal Indian e-commerce detector for marketplaces & D2C brand stores',
    language: 'js',
    content: hydrateOrigin(DETECTOR_JS, DEFAULT_APP_ORIGIN),
  },
  {
    path: 'utils/comparisonEngine.js',
    label: 'utils/comparisonEngine.js',
    summary: 'Exact-product comparison engine with Lower/Same/Higher price tags & live Picture Search links',
    language: 'js',
    content: hydrateOrigin(COMPARISON_ENGINE_JS, DEFAULT_APP_ORIGIN),
  },
];

async function renderExtensionIconBlob(size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new Blob([], { type: 'image/png' });
  }

  const radius = Math.round(size * 0.24);
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#D7F1E5');
  grad.addColorStop(0.55, '#EAE2F8');
  grad.addColorStop(1, '#FCECE6');

  ctx.beginPath();
  ctx.moveTo(radius, 0);
  ctx.lineTo(size - radius, 0);
  ctx.quadraticCurveTo(size, 0, size, radius);
  ctx.lineTo(size, size - radius);
  ctx.quadraticCurveTo(size, size, size - radius, size);
  ctx.lineTo(radius, size);
  ctx.quadraticCurveTo(0, size, 0, size - radius);
  ctx.lineTo(0, radius);
  ctx.quadraticCurveTo(0, 0, radius, 0);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = '#C7DDCF';
  ctx.lineWidth = Math.max(1, size * 0.04);
  ctx.stroke();

  ctx.fillStyle = '#195842';
  ctx.font = `700 ${Math.round(size * 0.58)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('₹', size / 2, size / 2 + size * 0.04);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob || new Blob([], { type: 'image/png' })), 'image/png');
  });
}

export async function downloadExtensionZip() {
  const zip = new JSZip();
  const activeOrigin = resolveLiveAppOrigin();

  const rawFiles = [
    { path: 'manifest.json', content: MANIFEST_JSON },
    { path: 'popup/popup.html', content: POPUP_HTML },
    { path: 'popup/popup.css', content: POPUP_CSS },
    { path: 'popup/popup.js', content: POPUP_JS },
    { path: 'content.css', content: CONTENT_CSS },
    { path: 'content.js', content: CONTENT_JS },
    { path: 'background.js', content: BACKGROUND_JS },
    { path: 'utils/detector.js', content: DETECTOR_JS },
    { path: 'utils/comparisonEngine.js', content: COMPARISON_ENGINE_JS },
  ];

  for (const file of rawFiles) {
    zip.file(file.path, hydrateOrigin(file.content, activeOrigin));
  }

  const [icon16, icon48, icon128] = await Promise.all([
    renderExtensionIconBlob(16),
    renderExtensionIconBlob(48),
    renderExtensionIconBlob(128),
  ]);

  zip.file('assets/icon16.png', icon16);
  zip.file('assets/icon48.png', icon48);
  zip.file('assets/icon128.png', icon128);

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'netcheapest-india-extension.zip';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
