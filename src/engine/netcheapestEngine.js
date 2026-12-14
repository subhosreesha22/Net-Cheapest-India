export const SUPPORTED_STORES = {
  flipkart: {
    id: 'flipkart',
    name: 'Flipkart',
    domain: 'flipkart.com',
    deepLinkPattern: '/<slug>/p/itm<id>',
    surfaceTone: '#EDF4FC',
    textTone: '#234A75',
  },
  amazon: {
    id: 'amazon',
    name: 'Amazon.in',
    domain: 'amazon.in',
    deepLinkPattern: '/<slug>/dp/<ASIN10>',
    surfaceTone: '#FCF3E6',
    textTone: '#7A4B14',
  },
  myntra: {
    id: 'myntra',
    name: 'Myntra',
    domain: 'myntra.com',
    deepLinkPattern: '/<slug>/<id>/buy',
    surfaceTone: '#FCEEF3',
    textTone: '#7D2C4D',
  },
  ajio: {
    id: 'ajio',
    name: 'Ajio',
    domain: 'ajio.com',
    deepLinkPattern: '/p/<productCode>',
    surfaceTone: '#EFF3F6',
    textTone: '#314554',
  },
  tatacliq: {
    id: 'tatacliq',
    name: 'Tata CLiQ',
    domain: 'tatacliq.com',
    deepLinkPattern: '/p-mp<id>',
    surfaceTone: '#F3EFFB',
    textTone: '#493373',
  },
  croma: {
    id: 'croma',
    name: 'Croma',
    domain: 'croma.com',
    deepLinkPattern: '/p/<sku>',
    surfaceTone: '#E9F7F1',
    textTone: '#1A5943',
  },
  reliancedigital: {
    id: 'reliancedigital',
    name: 'Reliance Digital',
    domain: 'reliancedigital.in',
    deepLinkPattern: '/product/<sku>',
    surfaceTone: '#EEF2FC',
    textTone: '#2A3F7A',
  },
  nykaa: {
    id: 'nykaa',
    name: 'Nykaa',
    domain: 'nykaa.com',
    deepLinkPattern: '/p/<productId>',
    surfaceTone: '#FDF0F4',
    textTone: '#852B4B',
  },
  vijaysales: {
    id: 'vijaysales',
    name: 'Vijay Sales',
    domain: 'vijaysales.com',
    deepLinkPattern: '/p/<productSlug>',
    surfaceTone: '#FDF2EC',
    textTone: '#7D3B26',
  },
};

/**
 * Extracts the first numeric INR amount from scraped strings
 * like "₹4,012₹4,012.00", "4,012", or "₹ 4,012.00".
 */
export function parseINRPrice(raw) {
  if (!raw) return 0;
  const match = String(raw).match(/([0-9]{1,3}(?:,[0-9]{2,3})+|\d+)(?:\.([0-9]{1,2}))?/);
  if (!match) return 0;
  const whole = match[1].replace(/,/g, '');
  const parsed = Number.parseFloat(whole);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatINR(amount) {
  const safe = Math.max(0, Math.round(amount));
  return `₹${new Intl.NumberFormat('en-IN').format(safe)}`;
}

/**
 * Builds Indian retail store search URLs for a given store ID and product query.
 */
export function buildStoreSearchUrl(storeId, query) {
  const clean = query.trim();
  const q = encodeURIComponent(clean);
  switch (storeId) {
    case 'flipkart':
      return `https://www.flipkart.com/search?q=${q}`;
    case 'amazon':
      return `https://www.amazon.in/s?k=${q}`;
    case 'croma':
      return `https://www.croma.com/searchB?q=${q}`;
    case 'tatacliq':
      return `https://www.tatacliq.com/search/?searchCategory=all&text=${q}`;
    case 'myntra':
      return `https://www.myntra.com/${clean.replace(/\s+/g, '-').toLowerCase()}`;
    case 'ajio':
      return `https://www.ajio.com/search/?text=${q}`;
    case 'reliancedigital':
      return `https://www.reliancedigital.in/search?q=${q}`;
    case 'nykaa':
      return `https://www.nykaa.com/search/result/?q=${q}`;
    case 'vijaysales':
      return `https://www.vijaysales.com/search/${q}`;
    default:
      return `https://www.google.com/search?q=${q}`;
  }
}

export const CATALOG_PRODUCTS = [
  {
    id: 'nike-air-force-1',
    title: "Nike Air Force 1 '07 Low White Sneakers",
    brand: 'Nike',
    category: 'Footwear',
    subtitle: 'Full-grain leather upper, Nike Air cushioning, classic court sole',
    image: '/src/assets/images/product_nike_af1_1797074856079.jpg',
    fallbackTone: '#E8F1FA',
    defaultSiteId: 'myntra',
    stores: [
      {
        storeId: 'ajio',
        storeName: 'Ajio',
        price: 6895,
        shippingCost: 0,
        deliveryTime: '2–3 days',
        url: 'https://www.ajio.com/search/?text=Nike+Air+Force+1',
        verifiedPattern: '/p/469421880_white',
        inStock: true,
      },
      {
        storeId: 'myntra',
        storeName: 'Myntra',
        price: 7495,
        shippingCost: 0,
        deliveryTime: 'Tomorrow',
        url: 'https://www.myntra.com/nike-air-force-1',
        verifiedPattern: '/nike-air-force-1-07/20481922/buy',
        inStock: true,
      },
      {
        storeId: 'flipkart',
        storeName: 'Flipkart',
        price: 7199,
        shippingCost: 0,
        deliveryTime: '2 days',
        url: 'https://www.flipkart.com/search?q=Nike+Air+Force+1',
        verifiedPattern: '/nike-air-force-1-07-sneakers/p/itm3f91a2c8e74b1',
        inStock: true,
      },
      {
        storeId: 'tatacliq',
        storeName: 'Tata CLiQ',
        price: 7350,
        shippingCost: 0,
        deliveryTime: '3–4 days',
        url: 'https://www.tatacliq.com/search/?searchCategory=all&text=Nike+Air+Force+1',
        verifiedPattern: '/p-mp000000018492104',
        inStock: true,
      },
    ],
    history: [
      { month: 'Jul', price: 8195 },
      { month: 'Aug', price: 7995 },
      { month: 'Sep', price: 7495 },
      { month: 'Oct', price: 6695 },
      { month: 'Nov', price: 7295 },
      { month: 'Dec', price: 6895 },
    ],
  },
  {
    id: 'iphone-15-128gb',
    title: 'Apple iPhone 15 (128 GB) — Pink',
    brand: 'Apple',
    category: 'Electronics',
    subtitle: 'Dynamic Island, 48MP Main camera, A16 Bionic chip, USB-C',
    image: '/src/assets/images/product_iphone_15_1797074855607.jpg',
    fallbackTone: '#FAEEF0',
    defaultSiteId: 'croma',
    stores: [
      {
        storeId: 'flipkart',
        storeName: 'Flipkart',
        price: 57999,
        shippingCost: 0,
        deliveryTime: 'Tomorrow',
        url: 'https://www.flipkart.com/search?q=iPhone+15+128GB',
        verifiedPattern: '/apple-iphone-15-pink-128-gb/p/itm7579ed94ca647',
        inStock: true,
      },
      {
        storeId: 'amazon',
        storeName: 'Amazon.in',
        price: 59499,
        shippingCost: 0,
        deliveryTime: 'Tomorrow',
        url: 'https://www.amazon.in/s?k=iPhone+15+128GB',
        verifiedPattern: '/Apple-iPhone-15-128-GB/dp/B0CHX3TW6X',
        inStock: true,
      },
      {
        storeId: 'croma',
        storeName: 'Croma',
        price: 61900,
        shippingCost: 0,
        deliveryTime: 'Same day',
        url: 'https://www.croma.com/searchB?q=iPhone+15+128GB',
        verifiedPattern: '/p/300652',
        inStock: true,
      },
      {
        storeId: 'reliancedigital',
        storeName: 'Reliance Digital',
        price: 60490,
        shippingCost: 0,
        deliveryTime: '1–2 days',
        url: 'https://www.reliancedigital.in/search?q=iPhone+15+128GB',
        verifiedPattern: '/product/493839312',
        inStock: true,
      },
      {
        storeId: 'vijaysales',
        storeName: 'Vijay Sales',
        price: 60990,
        shippingCost: 0,
        deliveryTime: '2 days',
        url: 'https://www.vijaysales.com/search/iPhone+15',
        verifiedPattern: '/p/apple-iphone-15-128gb',
        inStock: true,
      },
    ],
    history: [
      { month: 'Jul', price: 66999 },
      { month: 'Aug', price: 65499 },
      { month: 'Sep', price: 62999 },
      { month: 'Oct', price: 54999 },
      { month: 'Nov', price: 59999 },
      { month: 'Dec', price: 57999 },
    ],
  },
  {
    id: 'levis-511-slim',
    title: "Levi's 511 Slim Fit Stretch Denim Jeans",
    brand: "Levi's",
    category: 'Fashion',
    subtitle: 'Classic medium indigo wash, breathable cotton-elastane blend',
    image: '/src/assets/images/product_levis_511_1797074855841.jpg',
    fallbackTone: '#EAF3EE',
    defaultSiteId: 'amazon',
    stores: [
      {
        storeId: 'myntra',
        storeName: 'Myntra',
        price: 2149,
        shippingCost: 0,
        deliveryTime: 'Tomorrow',
        url: 'https://www.myntra.com/levi-511-jeans',
        verifiedPattern: '/levis-men-511-slim-fit/18472910/buy',
        inStock: true,
      },
      {
        storeId: 'ajio',
        storeName: 'Ajio',
        price: 2399,
        shippingCost: 0,
        deliveryTime: '2–3 days',
        url: 'https://www.ajio.com/search/?text=Levi+511+Jeans',
        verifiedPattern: '/p/460928174_indigo',
        inStock: true,
      },
      {
        storeId: 'amazon',
        storeName: 'Amazon.in',
        price: 2699,
        shippingCost: 0,
        deliveryTime: 'Tomorrow',
        url: 'https://www.amazon.in/s?k=Levi+511+Jeans',
        verifiedPattern: '/Levis-Mens-511-Slim-Jeans/dp/B09K4N2X8Q',
        inStock: true,
      },
      {
        storeId: 'flipkart',
        storeName: 'Flipkart',
        price: 2299,
        shippingCost: 40,
        deliveryTime: '2 days',
        url: 'https://www.flipkart.com/search?q=Levi+511+Jeans',
        verifiedPattern: '/levis-511-slim-men-blue-jeans/p/itm5c29d11a8b00e',
        inStock: true,
      },
      {
        storeId: 'tatacliq',
        storeName: 'Tata CLiQ',
        price: 2549,
        shippingCost: 0,
        deliveryTime: '3 days',
        url: 'https://www.tatacliq.com/search/?searchCategory=all&text=Levi+511+Jeans',
        verifiedPattern: '/p-mp000000014209871',
        inStock: true,
      },
    ],
    history: [
      { month: 'Jul', price: 3299 },
      { month: 'Aug', price: 2999 },
      { month: 'Sep', price: 2699 },
      { month: 'Oct', price: 1999 },
      { month: 'Nov', price: 2449 },
      { month: 'Dec', price: 2149 },
    ],
  },
  {
    id: 'samsung-galaxy-s24',
    title: 'Samsung Galaxy S24 5G (256 GB) — Cobalt Violet',
    brand: 'Samsung',
    category: 'Electronics',
    subtitle: 'Dynamic AMOLED 2X 120Hz display, triple pro-grade camera array',
    image: '/src/assets/images/product_samsung_s24_1797074856382.jpg',
    fallbackTone: '#F1ECF9',
    defaultSiteId: 'reliancedigital',
    stores: [
      {
        storeId: 'amazon',
        storeName: 'Amazon.in',
        price: 54999,
        shippingCost: 0,
        deliveryTime: 'Tomorrow',
        url: 'https://www.amazon.in/s?k=Samsung+Galaxy+S24+5G',
        verifiedPattern: '/Samsung-Galaxy-S24-5G-Violet/dp/B0CS5Z3T4M',
        inStock: true,
      },
      {
        storeId: 'flipkart',
        storeName: 'Flipkart',
        price: 56999,
        shippingCost: 0,
        deliveryTime: 'Tomorrow',
        url: 'https://www.flipkart.com/search?q=Samsung+Galaxy+S24+5G',
        verifiedPattern: '/samsung-galaxy-s24-5g-cobalt-violet/p/itm9c01f44e772a3',
        inStock: true,
      },
      {
        storeId: 'croma',
        storeName: 'Croma',
        price: 58999,
        shippingCost: 0,
        deliveryTime: '1–2 days',
        url: 'https://www.croma.com/searchB?q=Samsung+Galaxy+S24+5G',
        verifiedPattern: '/p/304459',
        inStock: true,
      },
      {
        storeId: 'reliancedigital',
        storeName: 'Reliance Digital',
        price: 59999,
        shippingCost: 0,
        deliveryTime: '2 days',
        url: 'https://www.reliancedigital.in/search?q=Samsung+Galaxy+S24+5G',
        verifiedPattern: '/product/494352156',
        inStock: true,
      },
    ],
    history: [
      { month: 'Jul', price: 69999 },
      { month: 'Aug', price: 64999 },
      { month: 'Sep', price: 61999 },
      { month: 'Oct', price: 53999 },
      { month: 'Nov', price: 57999 },
      { month: 'Dec', price: 54999 },
    ],
  },
  {
    id: 'botanical-serum-duo',
    title: 'Aurora Rose-Peach Hydrating Serum & Cream Duo',
    brand: 'Aurora Botanicals',
    category: 'Beauty',
    subtitle: '30ml barrier-repair niacinamide serum + 50ml ceramide cream',
    image: '/src/assets/images/product_nykaa_skincare_1797074857093.jpg',
    fallbackTone: '#FBF0EC',
    defaultSiteId: 'nykaa',
    stores: [
      {
        storeId: 'nykaa',
        storeName: 'Nykaa',
        price: 1649,
        shippingCost: 0,
        deliveryTime: 'Tomorrow',
        url: 'https://www.nykaa.com/search/result/?q=hydrating+serum+cream+duo',
        verifiedPattern: '/p/12489103',
        inStock: true,
      },
      {
        storeId: 'myntra',
        storeName: 'Myntra',
        price: 1799,
        shippingCost: 0,
        deliveryTime: '2 days',
        url: 'https://www.myntra.com/hydrating-serum-cream-duo',
        verifiedPattern: '/aurora-hydrating-serum-duo/27891024/buy',
        inStock: true,
      },
      {
        storeId: 'tatacliq',
        storeName: 'Tata CLiQ',
        price: 1749,
        shippingCost: 0,
        deliveryTime: '2–3 days',
        url: 'https://www.tatacliq.com/search/?searchCategory=all&text=hydrating+serum+cream',
        verifiedPattern: '/p-mp000000021049821',
        inStock: true,
      },
      {
        storeId: 'amazon',
        storeName: 'Amazon.in',
        price: 1899,
        shippingCost: 40,
        deliveryTime: 'Tomorrow',
        url: 'https://www.amazon.in/s?k=hydrating+serum+cream+duo',
        verifiedPattern: '/Hydrating-Serum-Ceramide-Cream/dp/B0C8M19R2K',
        inStock: true,
      },
    ],
    history: [
      { month: 'Jul', price: 2199 },
      { month: 'Aug', price: 2049 },
      { month: 'Sep', price: 1899 },
      { month: 'Oct', price: 1599 },
      { month: 'Nov', price: 1799 },
      { month: 'Dec', price: 1649 },
    ],
  },
];

export function compareCatalogProduct(item, activeSiteId) {
  const siteId = activeSiteId || item.defaultSiteId;
  const sortedStores = [...item.stores].sort(
    (a, b) => a.price + a.shippingCost - (b.price + b.shippingCost)
  );
  const lowest = sortedStores[0];
  const highest = sortedStores[sortedStores.length - 1];
  const currentOffer =
    item.stores.find((s) => s.storeId === siteId) ||
    item.stores.find((s) => s.storeId === item.defaultSiteId) ||
    sortedStores[sortedStores.length - 1];

  const currentPrice = currentOffer.price;
  const potentialSavings = Math.max(0, currentPrice - lowest.price);
  const savingsPercent =
    currentPrice > 0 ? Math.round((potentialSavings / currentPrice) * 100) : 0;
  const isCurrentBest = currentOffer.storeId === lowest.storeId || potentialSavings === 0;

  const avg = Math.round(
    item.stores.reduce((sum, s) => sum + s.price, 0) / item.stores.length
  );
  const historyPrices = item.history.map((h) => h.price);
  const allTimeLow = Math.min(...historyPrices, lowest.price);
  const allTimeHigh = Math.max(...historyPrices, highest.price);

  return {
    product: {
      id: item.id,
      title: item.title,
      brand: item.brand,
      category: item.category,
      image: item.image,
      fallbackTone: item.fallbackTone,
      currentPrice,
      siteId: currentOffer.storeId,
      siteName: currentOffer.storeName,
      url: currentOffer.url,
    },
    stores: sortedStores,
    lowestPrice: lowest.price,
    lowestStore: lowest.storeName,
    lowestStoreId: lowest.storeId,
    lowestStoreUrl: lowest.url,
    highestPrice: highest.price,
    averagePrice: avg,
    potentialSavings,
    savingsPercent,
    isCurrentBest,
    history: item.history,
    allTimeLow,
    allTimeHigh,
  };
}

/**
 * Generates deterministic multi-store comparison for any custom product query
 * and optional raw INR price string.
 */
export function compareCustomQuery(query, rawPriceString, activeSiteId = 'amazon') {
  const cleanTitle = query.trim();

  let hash = 0;
  for (let i = 0; i < cleanTitle.length; i++) {
    hash = (hash * 31 + cleanTitle.charCodeAt(i)) % 100000;
  }

  const parsedInput = rawPriceString ? parseINRPrice(rawPriceString) : 0;
  const basePrice = parsedInput >= 99 ? parsedInput : 2499 + (hash % 18) * 450;

  const isFashion = /jeans|shirt|shoe|sneaker|kurta|dress|jacket|clothing|wear|footwear|sandal|boot/i.test(cleanTitle);
  const isBeauty = /serum|cream|lipstick|cleanser|sunscreen|perfume|skincare|beauty/i.test(cleanTitle);

  const selectedStoreIds = isBeauty
    ? ['nykaa', 'myntra', 'tatacliq', 'amazon']
    : isFashion
      ? ['myntra', 'ajio', 'flipkart', 'amazon', 'tatacliq']
      : ['flipkart', 'amazon', 'croma', 'reliancedigital', 'vijaysales'];

  const slug = cleanTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 32);

  const multipliers = [0.91, 0.96, 1.0, 1.04, 1.07];

  const offers = selectedStoreIds.map((storeId, idx) => {
    const def = SUPPORTED_STORES[storeId];
    const m = multipliers[(idx + (hash % 3)) % multipliers.length];
    const price = Math.round((basePrice * m) / 10) * 10 - 1;
    return {
      storeId,
      storeName: def.name,
      price: Math.max(99, price),
      shippingCost: idx === 3 ? 49 : 0,
      deliveryTime: idx < 2 ? 'Tomorrow' : '2–3 days',
      url: buildStoreSearchUrl(storeId, cleanTitle),
      verifiedPattern:
        storeId === 'flipkart'
          ? `/${slug}/p/itm${(hash + 10421).toString(16)}a9`
          : storeId === 'amazon'
            ? `/${slug}/dp/B0${(hash + 41920).toString(36).toUpperCase().slice(0, 8)}`
            : storeId === 'croma'
              ? `/p/${260000 + (hash % 49000)}`
              : storeId === 'tatacliq'
                ? `/p-mp0000000${12000000 + hash}`
                : storeId === 'myntra'
                  ? `/${slug}/${18000000 + hash}/buy`
                  : `/p/${slug}`,
      inStock: true,
    };
  });

  const sorted = [...offers].sort((a, b) => a.price - b.price);
  const currentOffer =
    offers.find((o) => o.storeId === activeSiteId) || sorted[sorted.length - 1];
  const currentPrice = parsedInput >= 99 ? parsedInput : currentOffer.price;
  const lowest = sorted[0];
  const highest = sorted[sorted.length - 1];

  const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const historyFactors = [1.14, 1.08, 1.03, 0.94, 1.01, 1.0];
  const history = months.map((month, idx) => ({
    month,
    price: Math.round((lowest.price * historyFactors[idx]) / 10) * 10,
  }));

  const potentialSavings = Math.max(0, currentPrice - lowest.price);
  const savingsPercent =
    currentPrice > 0 ? Math.round((potentialSavings / currentPrice) * 100) : 0;

  return {
    product: {
      id: `custom-${slug || 'item'}`,
      title: cleanTitle,
      brand: cleanTitle.split(' ')[0] || 'Custom',
      category: isBeauty ? 'Beauty' : isFashion ? 'Fashion' : 'Electronics',
      image: '',
      fallbackTone: isBeauty ? '#FBF0EC' : isFashion ? '#EAF3EE' : '#F3EFFB',
      currentPrice,
      siteId: currentOffer.storeId,
      siteName: currentOffer.storeName,
      url: currentOffer.url,
    },
    stores: sorted,
    lowestPrice: lowest.price,
    lowestStore: lowest.storeName,
    lowestStoreId: lowest.storeId,
    lowestStoreUrl: lowest.url,
    highestPrice: highest.price,
    averagePrice: Math.round(offers.reduce((s, o) => s + o.price, 0) / offers.length),
    potentialSavings,
    savingsPercent,
    isCurrentBest: currentPrice <= lowest.price,
    history,
    allTimeLow: Math.min(...history.map((h) => h.price), lowest.price),
    allTimeHigh: Math.max(...history.map((h) => h.price), highest.price),
  };
}
