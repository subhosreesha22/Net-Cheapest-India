// Universal Canonical Product Identification, Fuzzy + Attribute Matching,
// Price Validation, Cross-Retailer Merge & Lowest-Price Engine for NetCheapest India.

export const CANONICAL_STORE_DIRECTORY = [
  { storeId: 'amazon', storeName: 'Amazon.in', domains: ['amazon.in'], deliveryTime: '1–2 days', categories: ['all'] },
  { storeId: 'flipkart', storeName: 'Flipkart', domains: ['flipkart.com'], deliveryTime: '1–3 days', categories: ['all'] },
  { storeId: 'myntra', storeName: 'Myntra', domains: ['myntra.com'], deliveryTime: '2–3 days', categories: ['fashion', 'footwear', 'beauty', 'bags', 'general'] },
  { storeId: 'ajio', storeName: 'Ajio', domains: ['ajio.com'], deliveryTime: '2–4 days', categories: ['fashion', 'footwear', 'beauty', 'bags', 'general'] },
  { storeId: 'nykaa', storeName: 'Nykaa', domains: ['nykaa.com'], deliveryTime: '2–4 days', categories: ['beauty'] },
  { storeId: 'tirabeauty', storeName: 'Tira Beauty', domains: ['tirabeauty.com'], deliveryTime: '2–4 days', categories: ['beauty'] },
  { storeId: 'tatacliq', storeName: 'Tata CLiQ', domains: ['tatacliq.com'], deliveryTime: '2–4 days', categories: ['all'] },
  { storeId: 'croma', storeName: 'Croma', domains: ['croma.com'], deliveryTime: '1–3 days', categories: ['electronics'] },
  { storeId: 'reliancedigital', storeName: 'Reliance Digital', domains: ['reliancedigital.in'], deliveryTime: '1–3 days', categories: ['electronics'] },
];

export const MATCH_STOPWORDS = new Set([
  'with', 'for', 'and', 'the', 'from', 'pack', 'india', 'indian', 'online', 'price',
  'original', 'genuine', 'latest', 'new', 'best', 'buy', 'upto', 'compatible', 'all',
  'men', 'mens', 'women', 'womens', 'unisex', 'boys', 'girls', 'kids', 'kid', 'skin',
  'boy', 'girl', 'ladies', 'lady', 'female', 'male', 'baby', 'babies', 'toddler',
  'toddlers', 'infant', 'ideal', 'gift', 'gifts', 'month', 'months', 'year', 'years',
  'cm', 'mm', 'pcs', 'piece', 'pieces', 'size', 'color', 'colour', 'label', 'brand',
  'collection', 'style', 'stylish', 'trendy', 'fashion', 'fashionable', 'designer',
  'fancy', 'luxury', 'elegant', 'classy', 'beautiful', 'gorgeous', 'modern',
  'casual', 'casuals', 'formal', 'festive', 'party', 'partywear', 'wedding', 'bridal', 'evening',
  'adult', 'adults',
  'daily', 'everyday', 'office', 'college', 'travel', 'regular', 'wear', 'occasion',
  'hand', 'shoulder', 'crossbody', 'chain', 'strap', 'straps', 'detachable',
  'adjustable', 'removable', 'convertible', 'spacious', 'compact', 'flap', 'zip',
  'zipper', 'zippered', 'pocket', 'pockets', 'compartment', 'compartments', 'closure',
  'clasp', 'buckle', 'lock', 'material', 'faux', 'vegan', 'matte', 'glossy', 'shiny',
  'shimmer', 'sparkle', 'metallic', 'textured', 'printed', 'solid', 'plain', 'embossed',
  'embroidered', 'beaded', 'satin', 'silk', 'jute', 'canvas', 'nylon', 'denim', 'wool',
  'linen', 'rayon', 'chiffon', 'georgette', 'viscose', 'premium', 'comfort',
  'comfortable', 'lightweight', 'breathable', 'support',
  'black', 'white', 'blue', 'red', 'green', 'pink', 'grey', 'gray', 'silver', 'gold',
  'golden', 'champagne', 'beige', 'brown', 'navy', 'olive', 'yellow', 'orange',
  'purple', 'maroon', 'burgundy', 'cream', 'ivory', 'peach', 'teal', 'tan',
  'lavender', 'rosegold', 'multicolor', 'multi',
  'soft', 'pu', 'ball', 'certified', 'aluminium', 'aluminum', 'titanium', 'mah',
  'leather', 'cotton', 'polyester', 'synthetic', 'mesh', 'rubber', 'magnetic',
  'portable', 'fast', 'charging', 'slim', 'durable', 'edition', 'cute', 'super',
  'huggable', 'washable', 'quality', 'plush', 'stuffed', 'plushie', 'cuddly',
  'lovable', 'adorable', 'extra',
  // Beauty / skincare marketing fluff that varies across Indian marketplaces
  'summers', 'summer', 'winter', 'monsoon', 'cast', 'broad', 'spectrum', 'uva', 'uvb',
  'protection', 'protect', 'protects', 'aloe', 'juice', 'cools', 'cooling', 'hydrates',
  'hydrating', 'hydration', 'hours', 'hour', 'hrs', 'hr', 'fruity', 'floral', 'fragrance',
  'scent', 'scented', 'non', 'greasy', 'sticky', 'water', 'resistant', 'waterproof',
  'sweatproof', 'dermatologically', 'tested', 'clinically', 'proven', 'paraben', 'sulphate',
  'sulfate', 'cruelty', 'free', 'natural', 'organic', 'pure', 'glow', 'glowing', 'brightening',
  'radiant', 'smooth', 'nourishing', 'moisturising', 'moisturizing', 'instant', 'absorption',
  'quick', 'absorbing', 'ultra', 'sheer', 'invisible', 'finish', 'dewy', 'tan', 'removal',
  'types', 'type', 'oily', 'dry', 'sensitive', 'combination', 'normal', 'enriched', 'infused',
  'pa', 'body', 'face', 'care', 'personal', 'bath', 'essentials', 'essential',
]);

export const GENERIC_CATEGORY_WORDS = new Set([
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
  'charger', 'powerbank', 'power', 'bank', 'cable', 'adaptive', 'noise', 'cancelling', 'anc',
  'bag', 'bags', 'backpack', 'backpacks', 'wallet', 'wallets', 'clutch', 'clutches',
  'purse', 'purses', 'handbag', 'handbags', 'sling', 'slingbag', 'tote', 'satchel',
  'potli', 'wristlet', 'pouch', 'pouches', 'messenger', 'duffel', 'duffle', 'luggage',
  'suitcase', 'trolley', 'briefcase', 'shoulderbag', 'cardholder', 'organizer',
  'belt', 'belts', 'sunglasses', 'eyewear', 'goggles', 'cap', 'caps', 'hat', 'hats',
  'scarf', 'stole', 'shawl', 'dupatta', 'gloves', 'socks', 'umbrella',
  'earring', 'earrings', 'necklace', 'necklaces', 'bracelet', 'bracelets', 'bangle', 'bangles',
  'pendant', 'anklet', 'mangalsutra', 'choker', 'brooch', 'jewellery', 'jewelry',
  'serum', 'cream', 'lotion', 'sunscreen', 'cleanser', 'shampoo', 'conditioner', 'perfume',
  'lipstick', 'moisturizer', 'moisturiser', 'gel', 'mist', 'spray', 'wash', 'scrub', 'oil',
  'butter', 'mask', 'toner', 'primer', 'foundation', 'concealer', 'mascara', 'eyeliner', 'kajal',
  'toy', 'toys', 'doll', 'dolls', 'play', 'game', 'games', 'item', 'product', 'animal', 'animals',
  'box', 'case', 'cover', 'holder', 'stand', 'bottle', 'flask', 'mug', 'cup', 'tumbler', 'container', 'jar',
]);

export const DISTINCT_LINE_WORDS = new Set([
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
  'teether', 'ruler', 'montessori', 'tower', 'car', 'truck', 'train', 'plane', 'teddy', 'bear',
  'octopus', 'unicorn', 'elephant', 'bunny', 'rabbit', 'dinosaur', 'dino', 'dog', 'puppy',
  'cat', 'kitty', 'panda', 'penguin', 'shark', 'whale', 'monkey', 'lion', 'tiger', 'duck',
  'frog', 'giraffe', 'dolphin', 'turtle', 'horse', 'fox', 'owl', 'avocado', 'peas', 'pod',
  'alligator', 'pillow', 'blanket', 'ring', 'rings', 'abacus', 'board',
]);

export const PLURAL_NORM = {
  toys: 'toy', dolls: 'doll', shoes: 'shoe', sneakers: 'sneaker', sandals: 'sandal',
  slippers: 'slipper', boots: 'boot', heels: 'heel', flats: 'flat', loafers: 'loafer',
  shirts: 'shirt', tshirts: 'tshirt', kurtas: 'kurta', kurtis: 'kurti', dresses: 'dress',
  sarees: 'saree', jackets: 'jacket', hoodies: 'hoodie', trousers: 'trouser',
  headphones: 'headphone', earphones: 'earphone', earbuds: 'earbud', speakers: 'speaker',
  watches: 'watch', phones: 'phone', laptops: 'laptop', bags: 'bag', backpacks: 'backpack',
  clutches: 'clutch', purses: 'purse', handbags: 'handbag', wallets: 'wallet', pouches: 'pouch',
  earrings: 'earring', necklaces: 'necklace', bracelets: 'bracelet', bangles: 'bangle',
  belts: 'belt', caps: 'cap', hats: 'hat', serums: 'serum', creams: 'cream',
  lotions: 'lotion', sunscreens: 'sunscreen',
  animals: 'animal', levis: 'levi', mens: 'men', womens: 'women',
};

export const COLOR_ALIAS_MAP = {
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
  grey: 'grey', gray: 'grey', slate: 'grey', ash: 'grey',
};

// Note: "plum" is intentionally NOT in COLOR_ALIAS_MAP because Plum is a major Indian beauty brand (Plum Goodness / Plum BodyLovin').

export const VISUAL_FASHION_CATEGORY_RE =
  /\b(clutch|clutches|purse|purses|handbag|handbags|bag|bags|sling|tote|potli|wallet|pouch|dress|saree|kurta|kurti|lehenga|shirt|tshirt|top|jacket|jeans|shoe|sneaker|heel|sandal|loafer|earring|necklace|bracelet|bangle|jewellery|jewelry|scarf|dupatta|lipstick|mascara|eyeliner|kajal|nail|polish)\b/i;

export function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : ' ';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : ' ';
    })
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

export function normalizeBrandAndAccents(text) {
  return decodeHtmlEntities(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/\b([a-z])['’]([a-z]{2,})\b/g, '$1$2')
    .replace(/['’]/g, '');
}

/**
 * Fold consecutive duplicate letters for spelling-tolerant canonicalization
 * (e.g., "lilly" -> "lily", "lily" -> "lily", "bodylovinn" -> "bodylovin").
 */
export function foldDoubleLetters(token) {
  const s = String(token || '').toLowerCase();
  if (s.length < 4 || /\d/.test(s)) return s;
  return s.replace(/([a-z])\1+/g, '$1');
}

/**
 * Bounded Levenshtein edit distance (early exit if distance exceeds maxDist).
 */
export function levenshteinWithin(a, b, maxDist = 2) {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev = new Array(lb + 1);
  let curr = new Array(lb + 1);
  for (let j = 0; j <= lb; j += 1) prev[j] = j;

  for (let i = 1; i <= la; i += 1) {
    curr[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j += 1) {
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

export function tokensFuzzyMatch(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (/\d/.test(a) || /\d/.test(b)) return false;
  if (foldDoubleLetters(a) === foldDoubleLetters(b)) return true;
  const minLen = Math.min(a.length, b.length);
  if (minLen < 4) return false;
  // Require same leading letter so unrelated short words never match
  if (a[0] !== b[0]) return false;
  const maxDist = minLen >= 7 ? 2 : 1;
  return levenshteinWithin(a, b, maxDist) <= maxDist;
}

export function normalizeStoreId(raw) {
  const s = String(raw || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!s) return '';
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
  if (s.includes('vijay')) return 'vijaysales';
  if (s.includes('jiomart')) return 'jiomart';
  if (s.includes('meesho')) return 'meesho';
  if (s.includes('zepto')) return 'zepto';
  if (s.includes('blinkit')) return 'blinkit';
  return s;
}

export function canonicalStoreNameFromId(storeId, fallbackName = '') {
  const norm = normalizeStoreId(storeId || fallbackName);
  const found = CANONICAL_STORE_DIRECTORY.find((s) => s.storeId === norm);
  if (found) return found.storeName;
  if (fallbackName) return String(fallbackName).trim();
  return norm ? norm.charAt(0).toUpperCase() + norm.slice(1) : 'Indian Store';
}

export function stripMarketingFluff(rawTitle) {
  let s = decodeHtmlEntities(rawTitle).replace(/\s+/g, ' ').trim();
  if (!s) return '';

  // Remove trailing pipe-delimited SEO claims while keeping volume/SPF/storage if embedded
  const pipeParts = s.split(/\s*\|\s*/);
  if (pipeParts.length > 1) {
    const kept = [pipeParts[0]];
    for (let i = 1; i < pipeParts.length; i += 1) {
      const part = pipeParts[i];
      // Only preserve trailing pipe segments if they contain an essential spec (volume, SPF, storage, model)
      if (/\b(\d+\s*(?:ml|g|gm|kg|l|gb|tb|oz)|spf\s*\d+|pa\++)\b/i.test(part)) {
        const specs = part.match(/\b(\d+(?:\.\d+)?\s*(?:ml|gm|gms|grams|g|kg|l|ltr|gb|tb|oz)|spf\s*\d+|pa\+{1,4})\b/gi);
        if (specs) kept.push(specs.join(' '));
      }
    }
    s = kept.join(' ');
  }

  // Strip common e-commerce SEO filler phrases
  s = s
    .replace(/\bfor\s+(?:summers?|winters?|all\s+skin\s+types?|oily\s+skin|dry\s+skin|sensitive\s+skin|daily\s+use|men\s*(?:&|and)\s*women|women\s*(?:&|and)\s*men)\b/gi, ' ')
    .replace(/\b(?:no\s+white\s+cast|broad\s+spectrum|uva\s*(?:&|and)\s*uvb\s*protection|hydrates\s+up\s*to\s*\d+\s*(?:hours?|hrs?)|cools?\s+skin(?:\s+by\s+\d+°?)?|fruity\s+floral\s+fragrance|dermatologically\s+tested|clinically\s+proven|water\s+resistant|non[- ]?greasy|quick\s+absorbing)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

/**
 * Extract normalized structured attributes from any raw listing title.
 */
export function extractStructuredAttributes(rawTitle) {
  const norm = normalizeBrandAndAccents(rawTitle);

  // Quantity / Volume / Weight (e.g. 200ml, 50g, 1kg, 100ml)
  let quantity = '';
  const volMatch = norm.match(/\b(\d+(?:\.\d+)?)\s*(ml|l|ltr|litre|liter|gm|gms|gram|grams|g|kg|oz)\b/i);
  if (volMatch) {
    const num = parseFloat(volMatch[1]);
    let unit = volMatch[2].toLowerCase();
    if (unit === 'gm' || unit === 'gms' || unit === 'gram' || unit === 'grams') unit = 'g';
    if (unit === 'ltr' || unit === 'litre' || unit === 'liter') unit = 'l';
    if (Number.isFinite(num) && num > 0) {
      if (unit === 'l' && num <= 5) {
        quantity = `${Math.round(num * 1000)}ml`;
      } else if (unit === 'kg' && num <= 5) {
        quantity = `${Math.round(num * 1000)}g`;
      } else {
        quantity = `${num}${unit}`;
      }
    }
  }

  // SPF rating (e.g. SPF 35 -> spf35)
  let spf = '';
  const spfMatch = norm.match(/\bspf[\s-]*(\d{1,3})\b/i);
  if (spfMatch) {
    spf = `spf${spfMatch[1]}`;
  }

  // Storage capacity (e.g. 128 GB -> 128gb) & RAM (e.g. 8 GB RAM -> 8gb)
  let storage = '';
  let ram = '';
  const storageMatches = Array.from(norm.matchAll(/\b(\d+)\s*(gb|tb)\b/gi));
  for (const m of storageMatches) {
    const val = Number(m[1]);
    const unit = m[2].toLowerCase();
    // Distinguish storage (>= 32GB or TB) from RAM (2..24GB)
    if (unit === 'tb' || val >= 32) {
      if (!storage) storage = `${val}${unit}`;
    } else if (unit === 'gb' && val >= 2 && val <= 24) {
      if (!ram) ram = `${val}gb`;
    }
  }

  // Footwear / apparel size (e.g. UK 9, US 10, EU 42, Size M/XL)
  let size = '';
  const numSizeMatch = norm.match(/\b(uk|us|eu|ind)[\s-]*(\d{1,2}(?:\.5)?)\b/i);
  if (numSizeMatch) {
    size = `${numSizeMatch[1].toLowerCase()}${numSizeMatch[2]}`;
  } else {
    const apparelSizeMatch = norm.match(/\bsize[\s:-]*(xs|s|m|l|xl|xxl|xxxl|2xl|3xl|\d{1,2})\b/i);
    if (apparelSizeMatch) {
      size = `size${apparelSizeMatch[1].toLowerCase()}`;
    }
  }

  // Pack count (e.g. Pack of 2, Set of 3)
  let packCount = '';
  const packMatch = norm.match(/\b(?:pack|set|combo)\s+of\s+(\d{1,2})\b/i);
  if (packMatch && Number(packMatch[1]) > 1) {
    packCount = `pack${packMatch[1]}`;
  }

  // Color groups
  const colorNorm = norm
    .replace(/\brose\s+gold\b/g, 'rosegold')
    .replace(/\boff[\s-]+white\b/g, 'offwhite')
    .replace(/\bjet[\s-]+black\b/g, 'jetblack')
    .replace(/[^a-z0-9\s]/g, ' ');
  const colorGroups = new Set();
  for (const w of colorNorm.split(/\s+/).filter(Boolean)) {
    if (COLOR_ALIAS_MAP[w]) colorGroups.add(COLOR_ALIAS_MAP[w]);
  }

  // Category classification
  let category = 'general';
  if (/sunscreen|body\s+lotion|moisturi|serum|cleanser|face\s*wash|shampoo|conditioner|lipstick|mascara|eyeliner|kajal|foundation|concealer|perfume|bodylovin|plum|nykaa|lakme|maybelline|loreal|mamaearth|cetaphil|minimalist|neutrogena|nivea|ponds|garnier|skincare|makeup|cosmetic/i.test(norm)) {
    category = 'beauty';
  } else if (/iphone|galaxy|pixel|oneplus|redmi|realme|macbook|laptop|headphone|earphone|earbud|airpods|speaker|smartwatch|charger|power\s*bank|tablet|monitor|keyboard|mouse|camera|tv|television|fridge|microwave|washing|sony|bose|jbl|boat|samsung|apple|dell|hp|lenovo|asus/i.test(norm)) {
    category = 'electronics';
  } else if (/shoe|sneaker|sandal|slipper|boot|heel|loafer|footwear|nike|adidas|puma|reebok|skechers|asics|campus|crocs|birkenstock/i.test(norm)) {
    category = 'footwear';
  } else if (/clutch|purse|handbag|sling|tote|potli|backpack|wallet|luggage|suitcase|trolley|briefcase/i.test(norm)) {
    category = 'bags';
  } else if (/kurta|kurti|saree|dress|shirt|tshirt|jeans|trouser|jacket|hoodie|lehenga|skirt|palazzo|top|blazer|sweater/i.test(norm)) {
    category = 'fashion';
  } else if (/soft\s+toy|plush|stuffed|doll|lego|hot\s+wheels|puzzle|montessori|rattle|teether|toy/i.test(norm)) {
    category = 'toys';
  }

  return {
    quantity,
    spf,
    storage,
    ram,
    size,
    packCount,
    colorGroups: Array.from(colorGroups),
    category,
  };
}

/**
 * Detect Amazon-style internal trailing seller/cosmetic batch codes (e.g. "LN5528" at end of
 * "Plum BodyLovin' Lily Miss Sunshine ... - 200ml LN5528") so they don't break cross-retailer IDs.
 */
export function isInternalTrailingBatchCode(token, rawTitle) {
  if (!token) return false;
  const t = String(token).toLowerCase();
  // Match 1-3 letters + 4-7 digits (e.g. ln5528, ab12345) OR 10-char ASIN (b0ds5wzpj3)
  const looksLikeBatchOrAsin =
    /^b0[a-z0-9]{8}$/.test(t) ||
    (/^[a-z]{1,3}\d{4,7}$/.test(t) && !/^(rtx|gtx|rx|wh|wf|mdr|eos|zfc|ilce|s\d|m\d|a\d)/i.test(t));
  if (!looksLikeBatchOrAsin) return false;

  const lowerRaw = normalizeBrandAndAccents(rawTitle);
  const pos = lowerRaw.lastIndexOf(t);
  // Treat as internal trailing code if it appears in the back 30% of a multi-word listing title
  // OR immediately follows a volume/weight token like "200ml ln5528".
  const words = lowerRaw.split(/\s+/).filter(Boolean);
  if (words.length >= 6 && pos >= lowerRaw.length * 0.62) return true;
  if (new RegExp(`\\b\\d+(?:ml|gm|g|kg|l|oz)\\s+${t}\\b`, 'i').test(lowerRaw)) return true;
  return false;
}

export function isOptionalVolumeOrWeightToken(tok) {
  return /^\d+(?:\.\d+)?(?:ml|gm|gms|g|kg|l|oz|cm|mm|inch)$/i.test(String(tok || ''));
}

export function isSignificantModelNumber(tok) {
  const s = String(tok || '').trim();
  if (!/^\d{1,2}$/.test(s)) return false;
  if (s === '07') return true;
  const n = Number(s);
  return Number.isInteger(n) && n >= 1 && n <= 25;
}

export function extractMatchTokens(rawTitle, { stripFluff = true } = {}) {
  const cleaned = stripFluff ? stripMarketingFluff(rawTitle) : decodeHtmlEntities(rawTitle);
  const norm = normalizeBrandAndAccents(cleaned)
    .replace(/\bspf[\s-]+(\d{1,3})\b/gi, 'spf$1')
    .replace(/\b(?:up\s*to\s+)?\d+\s*(?:hours?|hrs?|days?|months?|years?|yrs?)\b/gi, ' ')
    .replace(/\b(?:pack|set|combo)\s+of\s+\d{1,2}\b/gi, ' ')
    .replace(/\b(?:uk|us|eu|ind|size)[\s:-]*\d{1,2}(?:\.5)?\b/gi, ' ')
    .replace(/\b\d+\s*(?:pcs|pieces?|units?|pairs?)\b/gi, ' ')
    .replace(/(\d+(?:\.\d+)?)\s+(gb|tb|mb|ml|gm|gms|g|kg|l|oz|cm|mm|hz|w|mah|inch)\b/gi, '$1$2')
    .replace(/(\d+)\.(\d+)(ml|gm|g|kg|oz|cm|mm|inch)\b/gi, '$1$2$3')
    .replace(/[()|]+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ');

  const rawTokens = norm
    .split(/\s+/)
    .map((tok) => PLURAL_NORM[tok] || tok)
    .filter((tok) => (tok.length >= 2 || /^\d$/.test(tok)) && !MATCH_STOPWORDS.has(tok))
    .filter((tok) => !isInternalTrailingBatchCode(tok, rawTitle));

  return Array.from(new Set(rawTokens));
}

export function hasConflictingColor(targetQuery, candidateTitle) {
  const targetColors = new Set(extractStructuredAttributes(targetQuery).colorGroups);
  const candColors = new Set(extractStructuredAttributes(candidateTitle).colorGroups);
  if (targetColors.size > 0 && candColors.size > 0) {
    for (const c of targetColors) {
      if (candColors.has(c)) return false;
    }
    return true;
  }
  // For visual fashion/bags/jewelry, if the candidate explicitly advertises a color
  // (e.g. "INOVERA Black Clutch") that is absent from the source title, reject text-only match.
  if (
    targetColors.size === 0 &&
    candColors.size > 0 &&
    VISUAL_FASHION_CATEGORY_RE.test(`${targetQuery} ${candidateTitle}`)
  ) {
    return true;
  }
  return false;
}

export function hasConflictingSpecs(attrsA, attrsB) {
  // Reject mismatched quantities (e.g. 200ml vs 100ml, 50g vs 100g)
  if (attrsA.quantity && attrsB.quantity && attrsA.quantity !== attrsB.quantity) {
    return true;
  }
  // Reject mismatched SPF (e.g. SPF 35 vs SPF 50)
  if (attrsA.spf && attrsB.spf && attrsA.spf !== attrsB.spf) {
    return true;
  }
  // Reject mismatched storage (e.g. 128gb vs 256gb)
  if (attrsA.storage && attrsB.storage && attrsA.storage !== attrsB.storage) {
    return true;
  }
  // Reject mismatched RAM (e.g. 8gb vs 12gb)
  if (attrsA.ram && attrsB.ram && attrsA.ram !== attrsB.ram) {
    return true;
  }
  // Reject mismatched explicit size (e.g. uk9 vs uk10)
  if (attrsA.size && attrsB.size && attrsA.size !== attrsB.size) {
    return true;
  }
  // Reject mismatched multi-pack counts (e.g. Pack of 2 vs Pack of 3)
  if (attrsA.packCount && attrsB.packCount && attrsA.packCount !== attrsB.packCount) {
    return true;
  }
  return false;
}

export function hasSpecificModelToken(rawTitle, brandHint = '') {
  const tokens = extractMatchTokens(rawTitle);
  if (tokens.length <= 1) return false;
  const brandWords = brandHint
    ? new Set(
        normalizeBrandAndAccents(brandHint)
          .replace(/[^a-z0-9\s]/g, ' ')
          .trim()
          .split(/\s+/)
          .filter(Boolean)
      )
    : new Set([tokens[0]]);
  return tokens.slice(1).some(
    (tok) =>
      !brandWords.has(tok) &&
      !GENERIC_CATEGORY_WORDS.has(tok) &&
      !isOptionalVolumeOrWeightToken(tok) &&
      !/^spf\d+$/i.test(tok) &&
      (tok.length >= 3 || isSignificantModelNumber(tok) || (/\d/.test(tok) && tok.length >= 2))
  );
}

/**
 * Build a universal, retailer-independent canonical product identity.
 * Ensures that e.g. Amazon's "Plum BodyLovin' Lily Miss Sunshine SPF 35 PA+++ Sunscreen Body Lotion For Summers | ... - 200ml LN5528"
 * and Myntra's "Plum BodyLovin' Lilly Miss Sunshine SPF 35 PA+++ Body Sunscreen- 200 ml"
 * produce the EXACT SAME canonicalId.
 */
export function extractCanonicalProductIdentity(rawTitle, brandHint = '', extra = {}) {
  const originalTitle = decodeHtmlEntities(rawTitle || '').replace(/\s+/g, ' ').trim();
  const cleanedTitle = stripMarketingFluff(originalTitle);
  const attrs = extractStructuredAttributes(originalTitle);
  const tokens = extractMatchTokens(originalTitle, { stripFluff: true });

  const normalizedBrandHint = normalizeBrandAndAccents(brandHint || '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  // Use leading token as primary brand if brandHint isn't provided or isn't cleaner
  let brand = tokens[0] || normalizedBrandHint[0] || '';
  if (normalizedBrandHint.length > 0) {
    const hintFirst = normalizedBrandHint[0];
    if (tokens.includes(hintFirst) || !brand) {
      brand = hintFirst;
    }
  }
  const brandFolded = foldDoubleLetters(brand);

  // Extract specific product-line tokens (excluding brand, generic category words, volume, spf, storage)
  const specificTokensRaw = tokens.filter((tok) => {
    if (tok === brand || foldDoubleLetters(tok) === brandFolded) return false;
    if (GENERIC_CATEGORY_WORDS.has(tok)) return false;
    if (isOptionalVolumeOrWeightToken(tok)) return false;
    if (/^spf\d+$/i.test(tok) || /^\d+(?:gb|tb)$/i.test(tok)) return false;
    if (/^\d{1,2}$/.test(tok) && !isSignificantModelNumber(tok)) return false;
    return tok.length >= 3 || isSignificantModelNumber(tok) || /\d/.test(tok);
  });

  const specificFolded = Array.from(new Set(specificTokensRaw.map((t) => foldDoubleLetters(t)))).sort();

  // Category tokens (used when specificTokens is empty, e.g. generic fashion clutch)
  const categoryTokens = tokens
    .filter((tok) => GENERIC_CATEGORY_WORDS.has(tok))
    .slice(0, 2);

  // Build deterministic canonicalKey
  const keyParts = [];
  if (brandFolded) keyParts.push(brandFolded);
  if (specificFolded.length > 0) {
    keyParts.push(...specificFolded.slice(0, 6));
  } else {
    keyParts.push(...categoryTokens);
    if (attrs.colorGroups.length > 0) {
      keyParts.push(attrs.colorGroups[0]);
    }
  }
  if (attrs.spf) keyParts.push(attrs.spf);
  if (attrs.ram) keyParts.push(attrs.ram);
  if (attrs.storage) keyParts.push(attrs.storage);
  if (attrs.quantity) keyParts.push(attrs.quantity);
  if (attrs.packCount) keyParts.push(attrs.packCount);

  // For generic visual fashion items without specific model tokens, keep explicit color in canonical key
  if (specificFolded.length === 0 && attrs.colorGroups.length > 0 && !keyParts.includes(attrs.colorGroups[0])) {
    keyParts.push(attrs.colorGroups[0]);
  }

  const canonicalKey = keyParts
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 115) || 'product';

  // Generate clean display name (without SEO clutter)
  const displayTitle = cleanedTitle.slice(0, 140) || originalTitle.slice(0, 140);

  // Build multiple normalized search queries for cross-retailer recall
  const searchQueries = buildNormalizedSearchQueries({
    brand,
    specificTokens: specificTokensRaw,
    categoryTokens,
    attrs,
    cleanedTitle,
  });

  return {
    canonicalId: canonicalKey,
    canonicalKey,
    originalTitle,
    cleanedTitle: displayTitle,
    brand: brand || String(brandHint || '').trim(),
    category: extra.category || attrs.category || 'general',
    attributes: attrs,
    tokens,
    specificTokens: specificTokensRaw,
    specificFolded,
    hasSpecificModel: specificTokensRaw.length > 0,
    searchQueries,
  };
}

/**
 * Generate 3–4 deduplicated, retailer-friendly search queries including spelling variants
 * (e.g. lily <-> lilly) and compact core queries so title wording differences never hide a store.
 */
export function buildNormalizedSearchQueries({
  brand = '',
  specificTokens = [],
  categoryTokens = [],
  attrs = {},
  cleanedTitle = '',
}) {
  const queries = [];
  const add = (q) => {
    const clean = String(q || '')
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length < 3) return;
    const key = clean.toLowerCase();
    if (!queries.some((existing) => existing.toLowerCase() === key)) {
      queries.push(clean);
    }
  };

  const topSpecific = specificTokens.slice(0, 5);
  const topCat = categoryTokens.slice(0, 1);

  // Query 1: Brand + specific model line + primary spec (no marketing noise)
  add(
    [
      brand,
      ...topSpecific,
      attrs.spf ? attrs.spf.replace(/^spf(\d+)$/i, 'spf $1') : '',
      attrs.storage || '',
      attrs.quantity || '',
    ]
      .filter(Boolean)
      .join(' ')
  );

  // Query 2: Brand + specific model line + category (omits volume/SPF so stores with different formatting match)
  add([brand, ...topSpecific.slice(0, 4), ...topCat].filter(Boolean).join(' '));

  // Query 3: Common Indian retail spelling variant (lily <-> lilly, etc.)
  const altSpecific = topSpecific.map((t) => {
    if (t === 'lily') return 'lilly';
    if (t === 'lilly') return 'lily';
    return t;
  });
  if (altSpecific.join(' ') !== topSpecific.join(' ')) {
    add([brand, ...altSpecific, attrs.quantity || ''].filter(Boolean).join(' '));
  }

  // Query 4: Compact 3–4 word core query
  if (topSpecific.length >= 2) {
    add([brand, ...topSpecific.slice(0, 3)].filter(Boolean).join(' '));
  } else if (cleanedTitle) {
    add(cleanedTitle.split(/\s+/).slice(0, 6).join(' '));
  }

  return queries.slice(0, 4);
}

/**
 * Fuzzy, spelling-tolerant, quantity-aware, color-safe product title matcher.
 * Returns a score in [0, 1] (0 = rejected mismatch).
 */
export function scoreCanonicalProductMatch(sourceTitle, candidateTitle, options = {}) {
  const { brandHint = '', allowColorWildcard = false } = options;
  if (!sourceTitle || !candidateTitle) return 0;

  if (!allowColorWildcard && hasConflictingColor(sourceTitle, candidateTitle)) {
    return 0;
  }

  const sourceAttrs = extractStructuredAttributes(sourceTitle);
  const candAttrs = extractStructuredAttributes(candidateTitle);
  if (hasConflictingSpecs(sourceAttrs, candAttrs)) {
    return 0;
  }

  const targetTokens = extractMatchTokens(sourceTitle, { stripFluff: true });
  const candTokens = extractMatchTokens(candidateTitle, { stripFluff: true });
  if (targetTokens.length === 0 || candTokens.length === 0) return 0;

  const targetFoldedSet = new Set(targetTokens.map(foldDoubleLetters));
  const candFoldedSet = new Set(candTokens.map(foldDoubleLetters));
  const targetJoined = targetTokens.join(' ');
  const compactTarget = targetJoined.replace(/\s+/g, '');
  const candJoined = candTokens.join(' ');
  const compactCand = candJoined.replace(/\s+/g, '');

  const brand = (brandHint
    ? normalizeBrandAndAccents(brandHint).replace(/[^a-z0-9\s]/g, ' ').trim().split(/\s+/)[0]
    : '') || targetTokens[0];

  const brandMatched =
    candTokens.some((ct) => tokensFuzzyMatch(brand, ct)) ||
    candJoined.includes(brand) ||
    compactCand.includes(brand);
  if (!brandMatched) return 0;

  // Mandatory consumer numeric/model codes (including generation numbers 1..25 like iPhone 15 vs 14, Air Force 1 '07)
  const isMandatoryNumericToken = (tok) => {
    if (!/\d/.test(tok) || /^(1|2|3|4|5)g$/i.test(tok)) return false;
    if (isOptionalVolumeOrWeightToken(tok)) return false;
    if (/^spf\d+$/i.test(tok)) return false;
    if (/^\d{1,2}$/.test(tok) && !isSignificantModelNumber(tok)) return false;
    return true;
  };
  const numericTargets = targetTokens.filter(isMandatoryNumericToken);
  const numericCands = candTokens.filter(isMandatoryNumericToken);

  for (const numTok of numericTargets) {
    const exactOrCompact = /^\d{1,2}$/.test(numTok)
      ? candTokens.includes(numTok)
      : candTokens.includes(numTok) || compactCand.includes(numTok);
    if (!exactOrCompact) {
      return 0;
    }
  }
  for (const numTok of numericCands) {
    if (isSignificantModelNumber(numTok) && !targetTokens.includes(numTok)) {
      return 0;
    }
  }

  // Distinct model-line words (Pro/Max/Ultra/Dunk/Unicorn/etc.) must match bidirectionally
  for (const tok of candTokens) {
    if (
      DISTINCT_LINE_WORDS.has(tok) &&
      !targetFoldedSet.has(foldDoubleLetters(tok)) &&
      !targetJoined.includes(tok)
    ) {
      return 0;
    }
  }
  for (const tok of targetTokens) {
    if (
      DISTINCT_LINE_WORDS.has(tok) &&
      !candFoldedSet.has(foldDoubleLetters(tok)) &&
      !candJoined.includes(tok)
    ) {
      return 0;
    }
  }

  const specificTargets = targetTokens.filter(
    (tok) =>
      tok !== brand &&
      !GENERIC_CATEGORY_WORDS.has(tok) &&
      !isOptionalVolumeOrWeightToken(tok) &&
      !/^spf\d+$/i.test(tok) &&
      (tok.length >= 3 || isSignificantModelNumber(tok) || (/\d/.test(tok) && tok.length >= 2))
  );
  if (specificTargets.length === 0) return 0;

  let specificHits = 0;
  for (const st of specificTargets) {
    const matched =
      candTokens.some((ct) => tokensFuzzyMatch(st, ct)) ||
      candJoined.includes(st) ||
      compactCand.includes(st);
    if (matched) specificHits += 1;
  }

  const requiredSpecific =
    specificTargets.length <= 2
      ? specificTargets.length
      : Math.max(2, Math.ceil(specificTargets.length * 0.68));
  if (specificHits < requiredSpecific) return 0;

  const allSpecificMatched = specificTargets.length >= 3 && specificHits === specificTargets.length;
  const candSpecific = candTokens
    .slice(0, 12)
    .filter(
      (tok) =>
        tok !== brand &&
        !GENERIC_CATEGORY_WORDS.has(tok) &&
        !isOptionalVolumeOrWeightToken(tok) &&
        !/^spf\d+$/i.test(tok) &&
        tok.length >= 3
    );

  if (candSpecific.length >= 3) {
    let candHits = 0;
    for (const ct of candSpecific) {
      const matched =
        targetTokens.some((tt) => tokensFuzzyMatch(ct, tt)) ||
        targetJoined.includes(ct) ||
        compactTarget.includes(ct);
      if (matched) candHits += 1;
    }
    const minCandRatio = allSpecificMatched ? 0.35 : 0.48;
    if (candHits / candSpecific.length < minCandRatio) return 0;
  }

  // Weighted final score incorporating specific token recall + matching quantity/SPF bonuses
  const coreTargets = targetTokens.filter((t) => !isOptionalVolumeOrWeightToken(t));
  let hits = 0;
  for (const tok of coreTargets) {
    if (candTokens.some((ct) => tokensFuzzyMatch(tok, ct)) || candJoined.includes(tok)) {
      hits += 1;
    }
  }
  if (hits < 2) return 0;

  let score = 0.65 * (specificHits / Math.max(1, specificTargets.length)) +
    0.35 * (hits / Math.max(1, coreTargets.length));

  if (sourceAttrs.quantity && candAttrs.quantity && sourceAttrs.quantity === candAttrs.quantity) {
    score = Math.min(1, score + 0.06);
  }
  if (sourceAttrs.spf && candAttrs.spf && sourceAttrs.spf === candAttrs.spf) {
    score = Math.min(1, score + 0.04);
  }

  return Number(Math.min(1, score).toFixed(4));
}

/**
 * Determine which supported retailers are relevant for a product category.
 */
export function getTargetRetailersForCategory(category = 'general') {
  const cat = String(category || 'general').toLowerCase();
  if (cat === 'beauty') {
    return ['amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'tirabeauty', 'tatacliq'];
  }
  if (cat === 'electronics') {
    return ['amazon', 'flipkart', 'croma', 'reliancedigital', 'tatacliq'];
  }
  if (cat === 'fashion' || cat === 'footwear' || cat === 'bags') {
    return ['amazon', 'flipkart', 'myntra', 'ajio', 'tatacliq'];
  }
  return ['amazon', 'flipkart', 'myntra', 'ajio', 'tatacliq', 'croma', 'reliancedigital'];
}

/**
 * Strict, transparent Lowest-Price & Cross-Retailer Offer Merge Engine.
 *
 * Guarantees:
 * - Never copies current site's price to another retailer.
 * - Never includes unverified / unavailable / out-of-stock prices in lowest-price calculation.
 * - Merges fresh verified offers per storeId without overwriting newer verified offers with stale/incomplete ones.
 * - Never declares current site the absolute cheapest when searches are incomplete or blocked;
 *   uses "Lowest verified price among checked stores".
 * - Keeps unavailable/uncertain listings separated from verified offers.
 */
export function buildCanonicalComparisonResult({
  identity,
  currentSite = '',
  currentSiteId = '',
  currentPrice = 0,
  currentPriceVerified = false,
  currentUrl = '',
  currentInStock = true,
  currentImageUrl = '',
  verifiedOffers = [],
  unverifiedOffers = [],
  unavailableOffers = [],
  retailerStatuses = [],
  freshnessWindowMs = 20 * 60 * 1000,
}) {
  const nowIso = new Date().toISOString();
  const normCurrentId = normalizeStoreId(currentSiteId || currentSite);
  const normCurrentName = normCurrentId
    ? canonicalStoreNameFromId(normCurrentId, currentSite)
    : currentSite || '';

  // Deduplicate verified offers by canonical storeId (prefer fresher verified price, then higher matchScore, then lower price)
  const byStore = new Map();

  const considerVerified = (raw) => {
    const storeId = normalizeStoreId(raw.storeId || raw.storeName);
    if (!storeId) return;
    const price = Math.round(Number(raw.price ?? raw.priceINR ?? 0));
    const url = String(raw.url || '').trim();
    if (!Number.isFinite(price) || price < 50 || price > 2000000) return;
    if (!url || !/^https?:\/\//i.test(url)) return;
    if (raw.inStock === false) return;

    const checkedAt = raw.checkedAt || raw.lastCheckedAt || nowIso;
    const checkedTs = new Date(checkedAt).getTime() || Date.now();
    // Skip stale offers beyond freshnessWindowMs unless it's the current live page
    if (raw.source !== 'current' && Date.now() - checkedTs > freshnessWindowMs) {
      return;
    }

    const offer = {
      storeId,
      storeName: canonicalStoreNameFromId(storeId, raw.storeName),
      matchedTitle: String(raw.matchedTitle || raw.productTitle || identity.cleanedTitle || '').trim(),
      price,
      priceDisplay: `₹${price.toLocaleString('en-IN')}`,
      url,
      imageUrl: String(raw.imageUrl || '').trim(),
      inStock: true,
      priceVerified: true,
      isDirectProductPage: true,
      deliveryTime:
        raw.deliveryTime ||
        CANONICAL_STORE_DIRECTORY.find((s) => s.storeId === storeId)?.deliveryTime ||
        '2–4 days',
      matchScore: Number(raw.matchScore ?? raw.score ?? 0.8),
      sbertSimilarity: typeof raw.sbertSimilarity === 'number' ? raw.sbertSimilarity : undefined,
      mlMatchConfidence: typeof raw.mlMatchConfidence === 'number' ? raw.mlMatchConfidence : undefined,
      clipSimilarity: typeof raw.clipSimilarity === 'number' ? raw.clipSimilarity : undefined,
      colorSimilarity: typeof raw.colorSimilarity === 'number' ? raw.colorSimilarity : undefined,
      shapExplanation: Array.isArray(raw.shapExplanation) ? raw.shapExplanation : undefined,
      checkedAt: new Date(checkedTs).toISOString(),
      source: raw.source || 'live_adapter',
      isCurrent: Boolean(normCurrentId && storeId === normCurrentId),
    };

    const existing = byStore.get(storeId);
    if (!existing) {
      byStore.set(storeId, offer);
      return;
    }
    // Current live page always wins for its own storeId
    if (offer.isCurrent && offer.source === 'current') {
      byStore.set(storeId, offer);
      return;
    }
    if (existing.isCurrent && existing.source === 'current') {
      return;
    }
    // Prefer fresher verified offer; if within 60s of each other, prefer higher match score then lower price
    const existingTs = new Date(existing.checkedAt).getTime() || 0;
    if (checkedTs > existingTs + 60 * 1000) {
      byStore.set(storeId, offer);
    } else if (Math.abs(checkedTs - existingTs) <= 60 * 1000) {
      if (offer.matchScore > existing.matchScore + 0.05 || (Math.abs(offer.matchScore - existing.matchScore) <= 0.05 && offer.price < existing.price)) {
        byStore.set(storeId, offer);
      }
    }
  };

  for (const offer of verifiedOffers) {
    considerVerified(offer);
  }

  // Include current page ONLY as its own retailer if the backend independently verified its price & URL
  const parsedCurrentPrice = Math.round(Number(currentPrice || 0));
  if (normCurrentId && parsedCurrentPrice >= 50 && currentUrl && currentInStock !== false && currentPriceVerified === true) {
    considerVerified({
      storeId: normCurrentId,
      storeName: normCurrentName,
      matchedTitle: identity.originalTitle || identity.cleanedTitle,
      price: parsedCurrentPrice,
      url: currentUrl,
      imageUrl: currentImageUrl,
      inStock: true,
      matchScore: 1,
      checkedAt: nowIso,
      source: 'current_verified',
    });
  }

  // Sort verified stores strictly cheapest -> highest
  const stores = Array.from(byStore.values()).sort(
    (a, b) => a.price - b.price || (b.isCurrent ? 1 : 0) - (a.isCurrent ? 1 : 0)
  );

  // Isolate unverified offers separately (NEVER merged into verified stores or lowest-price math)
  const unverifiedByStore = new Map();
  for (const raw of unverifiedOffers) {
    const storeId = normalizeStoreId(raw.storeId || raw.storeName);
    if (!storeId || byStore.has(storeId)) continue;
    const rawPrice = Math.round(Number(raw.price ?? raw.priceINR ?? 0));
    if (!unverifiedByStore.has(storeId)) {
      unverifiedByStore.set(storeId, {
        storeId,
        storeName: canonicalStoreNameFromId(storeId, raw.storeName),
        matchedTitle: String(raw.matchedTitle || raw.productTitle || '').trim(),
        reportedPrice: Number.isFinite(rawPrice) && rawPrice >= 50 ? rawPrice : null,
        priceDisplay: Number.isFinite(rawPrice) && rawPrice >= 50 ? `₹${rawPrice.toLocaleString('en-IN')} (Unverified)` : 'Unverified',
        url: String(raw.url || '').trim(),
        priceVerified: false,
        reason: String(raw.reason || 'Could not be independently verified by the backend').trim(),
        checkedAt: raw.checkedAt || nowIso,
      });
    }
  }
  const normalizedUnverifiedOffers = Array.from(unverifiedByStore.values());

  // Deduplicate unavailable / uncertain listings (exclude any store that already has a verified listing)
  const unavailableByStore = new Map();
  for (const item of unavailableOffers) {
    const storeId = normalizeStoreId(item.storeId || item.storeName);
    if (!storeId || byStore.has(storeId)) continue;
    if (!unavailableByStore.has(storeId)) {
      unavailableByStore.set(storeId, {
        storeId,
        storeName: canonicalStoreNameFromId(storeId, item.storeName),
        matchedTitle: String(item.matchedTitle || item.productTitle || '').trim(),
        price: null,
        priceDisplay: item.inStock === false ? 'Out of stock' : 'Price unavailable',
        url: String(item.url || '').trim(),
        inStock: item.inStock !== false,
        priceVerified: false,
        reason: item.reason || (item.inStock === false ? 'Currently out of stock' : 'Selling price could not be verified'),
        checkedAt: item.checkedAt || nowIso,
      });
    }
  }
  const unavailableStores = Array.from(unavailableByStore.values());

  // Normalize retailer check statuses across all targeted & checked retailers
  const statusMap = new Map();
  for (const st of retailerStatuses) {
    const storeId = normalizeStoreId(st.storeId || st.storeName);
    if (!storeId) continue;
    statusMap.set(storeId, {
      storeId,
      storeName: canonicalStoreNameFromId(storeId, st.storeName),
      status: st.status || 'not_found',
      reason: st.reason || '',
      checkedAt: st.checkedAt || nowIso,
    });
  }
  for (const s of stores) {
    statusMap.set(s.storeId, {
      storeId: s.storeId,
      storeName: s.storeName,
      status: 'verified',
      reason: s.source === 'current' ? 'Verified from opened page' : 'Verified live selling price',
      checkedAt: s.checkedAt,
    });
  }
  for (const u of unavailableStores) {
    if (!statusMap.has(u.storeId) || statusMap.get(u.storeId).status !== 'verified') {
      statusMap.set(u.storeId, {
        storeId: u.storeId,
        storeName: u.storeName,
        status: u.inStock === false ? 'out_of_stock' : 'price_unavailable',
        reason: u.reason,
        checkedAt: u.checkedAt,
      });
    }
  }

  const normalizedStatuses = Array.from(statusMap.values());
  const failedStatuses = normalizedStatuses.filter((s) =>
    ['blocked', 'timeout', 'rate_limited', 'error'].includes(s.status)
  );
  const checkedStatuses = normalizedStatuses.filter((s) =>
    ['verified', 'not_found', 'price_unavailable', 'out_of_stock'].includes(s.status)
  );

  // Compute lowest-price metrics strictly from verified, in-stock offers
  const lowestOffer = stores[0] || null;
  const highestOffer = stores.length > 0 ? stores[stores.length - 1] : null;
  const lowestPrice = lowestOffer ? lowestOffer.price : 0;
  const highestPrice = highestOffer ? highestOffer.price : 0;
  const averagePrice =
    stores.length > 0
      ? Math.round(stores.reduce((sum, s) => sum + s.price, 0) / stores.length)
      : 0;

  // Baseline price for dynamic savings calculation:
  // If user is on a specific store with a verified price, compare against THAT store's price.
  // Otherwise (website catalog view), compare highest verified store vs lowest verified store.
  const currentOffer = normCurrentId ? stores.find((s) => s.storeId === normCurrentId) : null;
  const baselinePrice = currentOffer
    ? currentOffer.price
    : parsedCurrentPrice >= 50
      ? parsedCurrentPrice
      : highestPrice;

  const potentialSavings =
    lowestOffer && baselinePrice > lowestOffer.price ? baselinePrice - lowestOffer.price : 0;
  const savingsPercent =
    baselinePrice > 0 && potentialSavings > 0
      ? Math.round((potentialSavings / baselinePrice) * 100)
      : 0;

  // Annotate every verified offer with dynamic price difference labels
  for (const s of stores) {
    s.diffFromLowest = s.price - lowestPrice;
    s.diffFromCurrent = baselinePrice > 0 ? s.price - baselinePrice : 0;
    s.isLowest = s.price === lowestPrice;
    if (s.isCurrent && s.isLowest) {
      s.relationLabel = 'Current · Lowest checked';
    } else if (s.isCurrent) {
      s.relationLabel = `+₹${s.diffFromLowest.toLocaleString('en-IN')} vs lowest`;
    } else if (s.isLowest && potentialSavings > 0) {
      s.relationLabel = `Cheapest · Save ₹${potentialSavings.toLocaleString('en-IN')}`;
    } else if (s.isLowest) {
      s.relationLabel = 'Lowest checked';
    } else if (s.diffFromLowest === 0) {
      s.relationLabel = 'Same lowest price';
    } else {
      s.relationLabel = `+₹${s.diffFromLowest.toLocaleString('en-IN')} extra`;
    }
  }

  const partialCoverage = failedStatuses.length > 0;
  const isCurrentBest =
    Boolean(lowestOffer) &&
    (currentOffer
      ? currentOffer.price <= lowestPrice
      : parsedCurrentPrice > 0
        ? parsedCurrentPrice <= lowestPrice
        : stores.length <= 1);

  let verdictType = 'no_verified_offers';
  let verdictHeadline = 'Price unavailable';
  let verdictSubtext = 'Could not verify a live selling price right now.';

  if (stores.length > 0) {
    if (potentialSavings > 0 && lowestOffer && (!currentOffer || lowestOffer.storeId !== currentOffer.storeId)) {
      verdictType = 'cheaper_elsewhere';
      verdictHeadline = `Cheaper on ${lowestOffer.storeName}`;
      verdictSubtext = `Save ₹${potentialSavings.toLocaleString('en-IN')} (${savingsPercent}%) vs ₹${baselinePrice.toLocaleString('en-IN')}${normCurrentName ? ` on ${normCurrentName}` : ''} · Verified across ${checkedStatuses.length} checked store${checkedStatuses.length === 1 ? '' : 's'}`;
    } else if (stores.length === 1 && partialCoverage) {
      verdictType = 'incomplete_check';
      verdictHeadline = 'Lowest verified price among checked stores';
      verdictSubtext = `Only ${stores[0].storeName} could be verified right now (${failedStatuses.map((f) => f.storeName).join(', ')} could not be accessed).`;
    } else {
      verdictType = 'lowest_checked';
      verdictHeadline = 'Lowest verified price among checked stores';
      verdictSubtext = partialCoverage
        ? `Checked ${checkedStatuses.length} stores (${stores.length} matched) · ${failedStatuses.length} store${failedStatuses.length === 1 ? '' : 's'} unavailable`
        : `Checked ${checkedStatuses.length} stores · All ${stores.length} matched listing${stores.length === 1 ? '' : 's'} verified`;
    }
  }

  return {
    canonicalId: identity.canonicalId,
    canonicalKey: identity.canonicalKey,
    identity: {
      canonicalId: identity.canonicalId,
      cleanedTitle: identity.cleanedTitle,
      brand: identity.brand,
      category: identity.category,
      attributes: identity.attributes,
      searchQueries: identity.searchQueries,
    },
    stores,
    unverifiedOffers: normalizedUnverifiedOffers,
    unavailableStores,
    retailerStatuses: normalizedStatuses,
    checkedStores: checkedStatuses.map((s) => s.storeName),
    failedStores: failedStatuses.map((s) => ({
      storeId: s.storeId,
      storeName: s.storeName,
      status: s.status,
      reason: s.reason,
    })),
    partialCoverage,
    allChecked: !partialCoverage && normalizedStatuses.length > 0,
    lowestPrice,
    lowestStore: lowestOffer ? lowestOffer.storeName : '',
    lowestStoreId: lowestOffer ? lowestOffer.storeId : '',
    lowestStoreUrl: lowestOffer ? lowestOffer.url : '',
    highestPrice,
    averagePrice,
    potentialSavings,
    savingsPercent,
    isCurrentBest,
    hasCheaperElsewhere: verdictType === 'cheaper_elsewhere',
    verdictType,
    verdictHeadline,
    verdictSubtext,
    verifiedAt: nowIso,
  };
}
