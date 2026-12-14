import { useState } from 'react';
import {
  CheckCircle2,
  Droplets,
  Footprints,
  Headphones,
  Shirt,
  Smartphone,
  Watch,
  X,
} from 'lucide-react';

export const SHOPPING_CATEGORIES = [
  {
    id: 'clothing',
    name: 'Clothing',
    subtitle: 'Dresses, kurtas, denim, shirts & everyday wear',
    surface: '#F3EFFB',
    border: '#E3D9F5',
    iconColor: '#4E3B75',
    icon: 'clothing',
    brands: ["Levi's", 'Allen Solly', 'H&M', 'Zara', 'Aurelia', 'U.S. Polo Assn.'],
    products: [
      {
        id: 'cl-levis-511',
        brand: "Levi's",
        title: "Levi's Men 511 Slim Fit Mid-Rise Jeans",
        subcategory: 'Denim Jeans',
        referencePrice: 2899,
      },
      {
        id: 'cl-levis-trucker',
        brand: "Levi's",
        title: "Levi's Men Classic Cotton Denim Jacket",
        subcategory: 'Jackets',
        referencePrice: 3699,
      },
      {
        id: 'cl-allensolly-shirt',
        brand: 'Allen Solly',
        title: 'Allen Solly Men Slim Fit Cotton Formal Shirt',
        subcategory: 'Formal Shirts',
        referencePrice: 1799,
      },
      {
        id: 'cl-allensolly-polo',
        brand: 'Allen Solly',
        title: 'Allen Solly Men Solid Collar Polo T-Shirt',
        subcategory: 'Polo T-Shirts',
        referencePrice: 1199,
      },
      {
        id: 'cl-hm-hoodie',
        brand: 'H&M',
        title: 'H&M Relaxed Fit Cotton Blend Hoodie',
        subcategory: 'Hoodies & Sweatshirts',
        referencePrice: 1999,
      },
      {
        id: 'cl-hm-dress',
        brand: 'H&M',
        title: 'H&M Women Pleated A-Line Midi Dress',
        subcategory: 'Dresses',
        referencePrice: 2299,
      },
      {
        id: 'cl-zara-blazer',
        brand: 'Zara',
        title: 'Zara Tailored Double-Breasted Structured Blazer',
        subcategory: 'Blazers',
        referencePrice: 5490,
      },
      {
        id: 'cl-aurelia-kurta',
        brand: 'Aurelia',
        title: 'Aurelia Women Ethnic Embroidered Kurta Palazzo Set',
        subcategory: 'Ethnic Sets',
        referencePrice: 2499,
      },
      {
        id: 'cl-uspa-chinos',
        brand: 'U.S. Polo Assn.',
        title: 'U.S. Polo Assn. Men Tapered Fit Stretch Chinos',
        subcategory: 'Trousers & Chinos',
        referencePrice: 2199,
      },
    ],
  },
  {
    id: 'shoes',
    name: 'Shoes',
    subtitle: 'Running shoes, sneakers, trainers & daily footwear',
    surface: '#EDF4FC',
    border: '#D1E3F7',
    iconColor: '#234A75',
    icon: 'shoes',
    brands: ['Campus', 'Nike', 'Adidas', 'Puma', 'Skechers'],
    products: [
      {
        id: 'sh-campus-first',
        brand: 'Campus',
        title: 'Campus Men First Running Shoes',
        subcategory: 'Running Shoes',
        referencePrice: 1218,
      },
      {
        id: 'sh-nike-downshifter',
        brand: 'Nike',
        title: 'Nike Downshifter 13 Road Running Shoes',
        subcategory: 'Running Shoes',
        referencePrice: 4295,
      },
      {
        id: 'sh-nike-court',
        brand: 'Nike',
        title: 'Nike Court Vision Low Next Nature Sneakers',
        subcategory: 'Casual Sneakers',
        referencePrice: 4995,
      },
      {
        id: 'sh-adidas-ultrarun',
        brand: 'Adidas',
        title: 'Adidas Runfalcon 5 Running Shoes',
        subcategory: 'Running Shoes',
        referencePrice: 4599,
      },
      {
        id: 'sh-puma-softride',
        brand: 'Puma',
        title: 'Puma Softride Enzo Evo Walking Shoes',
        subcategory: 'Walking Shoes',
        referencePrice: 3499,
      },
      {
        id: 'sh-skechers-gowalk',
        brand: 'Skechers',
        title: 'Skechers Go Walk Flex Slip-On Shoes',
        subcategory: 'Slip-On Footwear',
        referencePrice: 4799,
      },
    ],
  },
  {
    id: 'phones',
    name: 'Phones',
    subtitle: 'Smartphones, power banks, cases & fast chargers',
    surface: '#FDF0EC',
    border: '#F3D6CC',
    iconColor: '#7C3A32',
    icon: 'phones',
    brands: ['Apple', 'Samsung', 'OnePlus', 'Nothing', 'Google'],
    products: [
      {
        id: 'ph-apple-15',
        brand: 'Apple',
        title: 'Apple iPhone 15 128 GB',
        subcategory: '5G Smartphones',
        referencePrice: 64999,
      },
      {
        id: 'ph-samsung-s24',
        brand: 'Samsung',
        title: 'Samsung Galaxy S24 5G 256 GB',
        subcategory: '5G Smartphones',
        referencePrice: 62999,
      },
      {
        id: 'ph-oneplus-13r',
        brand: 'OnePlus',
        title: 'OnePlus 13R 5G 256 GB',
        subcategory: '5G Smartphones',
        referencePrice: 42999,
      },
      {
        id: 'ph-nothing-2a',
        brand: 'Nothing',
        title: 'Nothing Phone (2a) 5G 128 GB',
        subcategory: '5G Smartphones',
        referencePrice: 23999,
      },
      {
        id: 'ph-pixel-8a',
        brand: 'Google',
        title: 'Google Pixel 8a 128 GB',
        subcategory: '5G Smartphones',
        referencePrice: 39999,
      },
    ],
  },
  {
    id: 'electronics',
    name: 'Electronics',
    subtitle: 'TVs, headphones, speakers, laptops & home gadgets',
    surface: '#EAF7F1',
    border: '#CBEBD9',
    iconColor: '#1A5943',
    icon: 'electronics',
    brands: ['LG', 'Samsung', 'JBL', 'boAt', 'Apple'],
    products: [
      {
        id: 'el-lg-4k-tv',
        brand: 'LG',
        title: 'LG 43 inch 4K Ultra HD Smart LED TV',
        subcategory: 'Smart TVs',
        referencePrice: 31990,
      },
      {
        id: 'el-samsung-tv',
        brand: 'Samsung',
        title: 'Samsung 43 inch Crystal 4K UHD Smart TV',
        subcategory: 'Smart TVs',
        referencePrice: 30490,
      },
      {
        id: 'el-jbl-tune',
        brand: 'JBL',
        title: 'JBL Tune 770NC Adaptive Noise Cancelling Headphones',
        subcategory: 'Headphones',
        referencePrice: 5999,
      },
      {
        id: 'el-boat-airdopes',
        brand: 'boAt',
        title: 'boAt Nirvana Ion ANC Wireless Earbuds',
        subcategory: 'Wireless Earbuds',
        referencePrice: 2499,
      },
      {
        id: 'el-apple-macbook',
        brand: 'Apple',
        title: 'Apple MacBook Air M2 13-inch 256 GB',
        subcategory: 'Laptops',
        referencePrice: 79990,
      },
    ],
  },
  {
    id: 'beauty',
    name: 'Beauty',
    subtitle: 'Skincare serums, sunscreens, cleansers & essentials',
    surface: '#FCEEF3',
    border: '#F2D5E0',
    iconColor: '#7D2C4D',
    icon: 'beauty',
    brands: ['Minimalist', 'Cetaphil', 'Dot & Key', "L'Oréal Paris"],
    products: [
      {
        id: 'be-minimalist-niacin',
        brand: 'Minimalist',
        title: 'Minimalist 10% Niacinamide Face Serum 30 ml',
        subcategory: 'Face Serums',
        referencePrice: 599,
      },
      {
        id: 'be-cetaphil-cleanser',
        brand: 'Cetaphil',
        title: 'Cetaphil Gentle Skin Cleanser 250 ml',
        subcategory: 'Cleansers',
        referencePrice: 699,
      },
      {
        id: 'be-dotkey-sunscreen',
        brand: 'Dot & Key',
        title: 'Dot & Key Vitamin C + E Super Bright Sunscreen SPF 50',
        subcategory: 'Sunscreen',
        referencePrice: 445,
      },
      {
        id: 'be-loreal-hyaluron',
        brand: "L'Oréal Paris",
        title: "L'Oréal Paris Glycolic Bright Serum 30 ml",
        subcategory: 'Face Serums',
        referencePrice: 749,
      },
    ],
  },
  {
    id: 'accessories',
    name: 'Accessories',
    subtitle: 'Watches, backpacks, power banks & everyday gear',
    surface: '#F7F3EA',
    border: '#EAE0CC',
    iconColor: '#6E5221',
    icon: 'accessories',
    brands: ['Titan', 'Fossil', 'DailyObjects', 'Wildcraft'],
    products: [
      {
        id: 'ac-titan-neo',
        brand: 'Titan',
        title: 'Titan Neo Splash Quartz Analog Watch',
        subcategory: 'Watches',
        referencePrice: 5995,
      },
      {
        id: 'ac-fossil-gen',
        brand: 'Fossil',
        title: 'Fossil Chronograph Stainless Steel Watch',
        subcategory: 'Watches',
        referencePrice: 9495,
      },
      {
        id: 'ac-dailyobjects-qi2',
        brand: 'DailyObjects',
        title: 'DailyObjects Loop Qi2 10000 mAh Power Bank Titanium',
        subcategory: 'Tech Accessories',
        referencePrice: 5999,
      },
      {
        id: 'ac-wildcraft-pack',
        brand: 'Wildcraft',
        title: 'Wildcraft Wiki 35L Laptop Backpack',
        subcategory: 'Backpacks',
        referencePrice: 1799,
      },
    ],
  },
];

function CategoryIcon({ icon, color }) {
  const style = { color };
  switch (icon) {
    case 'clothing':
      return <Shirt className="w-5 h-5" style={style} />;
    case 'electronics':
      return <Headphones className="w-5 h-5" style={style} />;
    case 'shoes':
      return <Footprints className="w-5 h-5" style={style} />;
    case 'phones':
      return <Smartphone className="w-5 h-5" style={style} />;
    case 'beauty':
      return <Droplets className="w-5 h-5" style={style} />;
    case 'accessories':
      return <Watch className="w-5 h-5" style={style} />;
    default:
      return null;
  }
}

export function CatalogSection({
  selectedCategoryId,
  selectedProductId,
  onSelectCategory,
  onToggleProduct,
}) {
  const [selectedBrand, setSelectedBrand] = useState('All');

  const activeCategory =
    SHOPPING_CATEGORIES.find((c) => c.id === selectedCategoryId) || null;

  const handleCategoryClick = (categoryId) => {
    if (selectedCategoryId === categoryId) {
      onSelectCategory(null);
      setSelectedBrand('All');
      return;
    }
    onSelectCategory(categoryId);
    setSelectedBrand('All');
  };

  const visibleProducts = activeCategory
    ? selectedBrand === 'All'
      ? activeCategory.products
      : activeCategory.products.filter((p) => p.brand === selectedBrand)
    : [];

  return (
    <section id="categories" className="py-14 border-t border-[#ECE6EE]">
      <div className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-9">
          <div>
            <p className="text-sm font-medium text-[#5A4C73] mb-1.5">
              Shopping Sections
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#26212C] tracking-tight">
              Browse by category
            </h2>
            <p className="text-sm text-[#61586E] mt-2 max-w-xl leading-relaxed">
              Choose a category to explore brands and products, then click any product to compare
              websites selling it from cheapest to highest.
            </p>
          </div>

          {activeCategory && (
            <button
              type="button"
              onClick={() => {
                onSelectCategory(null);
                setSelectedBrand('All');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FDF0EC] hover:bg-[#F9E1D9] text-[#7C3A32] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start md:self-auto cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Deselect
            </button>
          )}
        </div>

        {/* Category Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {SHOPPING_CATEGORIES.map((category) => {
            const isSelected = selectedCategoryId === category.id;

            return (
              <button
                key={category.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleCategoryClick(category.id)}
                className={`group text-left rounded-2xl p-6 transition-all cursor-pointer border flex flex-col justify-between gap-5 ${
                  isSelected
                    ? 'bg-white ring-2 ring-[#2E7D63] border-[#2E7D63] shadow-[0_14px_30px_-14px_rgba(46,125,99,0.22)]'
                    : 'bg-white border-[#ECE6EE] hover:border-[#CFC3E2] hover:-translate-y-0.5'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div
                    className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border"
                    style={{
                      backgroundColor: category.surface,
                      borderColor: category.border,
                    }}
                  >
                    <CategoryIcon icon={category.icon} color={category.iconColor} />
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      isSelected ? 'text-[#1E6A4E]' : 'text-[#756B84]'
                    }`}
                  >
                    {isSelected ? 'Selected' : `${category.brands.length} brands`}
                  </span>
                </div>

                <div>
                  <h3 className="font-display text-lg font-bold text-[#26212C] mb-1.5">
                    {category.name}
                  </h3>
                  <p className="text-xs text-[#61586E] leading-relaxed">
                    {category.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Brands & Categorized Products Drawer */}
        {activeCategory && (
          <div className="mt-8 soft-card rounded-3xl p-6 sm:p-7">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#EFEAF3]">
              <div>
                <p className="text-xs font-semibold text-[#5A4C73] mb-1">
                  {activeCategory.name} · Brands & Products
                </p>
                <h3 className="font-display text-xl font-bold text-[#26212C]">
                  Pick a brand or product to compare prices
                </h3>
              </div>

              {/* Brand Filter Buttons */}
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Brands in ${activeCategory.name}`}>
                <button
                  type="button"
                  onClick={() => setSelectedBrand('All')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    selectedBrand === 'All'
                      ? 'bg-[#26212C] text-white'
                      : 'bg-[#F5F2F8] text-[#5C5368] hover:bg-[#EAE3F2]'
                  }`}
                >
                  All Brands
                </button>
                {activeCategory.brands.map((brand) => (
                  <button
                    key={brand}
                    type="button"
                    onClick={() => setSelectedBrand(brand)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      selectedBrand === brand
                        ? 'bg-[#2E7D63] text-white'
                        : 'bg-[#F5F2F8] text-[#5C5368] hover:bg-[#EAE3F2]'
                    }`}
                  >
                    {brand}
                  </button>
                ))}
              </div>
            </div>

            {/* Categorized Products Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-6">
              {visibleProducts.map((product) => {
                const isProductSelected = selectedProductId === product.id;

                return (
                  <button
                    key={product.id}
                    type="button"
                    aria-pressed={isProductSelected}
                    onClick={() => onToggleProduct(product, activeCategory.name)}
                    className={`text-left rounded-2xl p-4 border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                      isProductSelected
                        ? 'bg-[#F0FAF5] border-[#2E7D63] ring-1 ring-[#2E7D63]'
                        : 'bg-[#FAF8FB] border-[#EFEAF3] hover:bg-white hover:border-[#CFC3E2]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-xs font-bold text-[#4E3B75]">
                          {product.brand}
                        </span>
                        <span className="text-[11px] font-medium text-[#756B84]">
                          {product.subcategory}
                        </span>
                      </div>
                      <h4 className="text-sm font-semibold text-[#26212C] leading-snug">
                        {product.title}
                      </h4>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-[#ECE6F0]">
                      <span className="text-xs text-[#6B627A]">
                        {isProductSelected ? 'Comparing cheapest → highest' : 'Compare across stores'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          isProductSelected ? 'text-[#1E6A4E]' : 'text-[#2E7D63]'
                        }`}
                      >
                        {isProductSelected ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Selected
                          </>
                        ) : (
                          'Compare →'
                        )}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
