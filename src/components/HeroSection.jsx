import { useState } from 'react';
import { Bell, Camera, CheckCircle2, ShoppingBag, TrendingDown } from 'lucide-react';

const DEMO_STEPS = [
  {
    id: 'browse',
    tab: '1. Browse',
    stepLabel: 'Step 1 · Automatic detection',
    title: 'Open any product page while shopping',
    summary:
      'When you open an item such as a phone, clothing, shoes, or electronics on an Indian shopping website, NetCheapest automatically reads the product details and selling price.',
    cardTag: 'On-page detection',
    cardHeadline: 'Exact item & selling price detected',
    cardDetail:
      'Skips search lists, crossed-out MRPs, and EMI banners so only the real selling price is compared.',
    accentBg: 'bg-[#F3EFFB]',
    accentBorder: 'border-[#DFD5F2]',
    accentText: 'text-[#453563]',
    highlights: [
      'Works on product pages across Indian shopping websites',
      'Reads the real selling price in Rupees (₹)',
      'Captures the reference product picture automatically',
    ],
  },
  {
    id: 'compare',
    tab: '2. Compare',
    stepLabel: 'Step 2 · Exact cross-site check',
    title: 'See whether the same item is cheaper elsewhere',
    summary:
      'NetCheapest matches the exact same item across other stores. If a lower price exists, it redirects you straight to that specific listing — otherwise it confirms your current site is already the lowest.',
    cardTag: 'Transparent verdict',
    cardHeadline: 'Cheaper deal highlighted · or Lowest Here confirmed',
    cardDetail:
      'Shows matching listings clearly labeled as Lower, Same price, or Higher so you can verify before buying.',
    accentBg: 'bg-[#EAF7F1]',
    accentBorder: 'border-[#C8E7D6]',
    accentText: 'text-[#174D3B]',
    highlights: [
      'Never swaps in a different model or unrelated item',
      'Redirects directly to the exact lower-priced product page',
      'Confirms clearly when no cheaper price exists elsewhere',
    ],
  },
  {
    id: 'lens',
    tab: '3. Visual & Alerts',
    stepLabel: 'Step 3 · Picture Search & Drop Alerts',
    title: 'Match by photo or track future price drops',
    summary:
      'Upload a screenshot of any clothing, footwear, phone, or accessory to inspect visual matches, or save a target price drop alert to your browser watchlist.',
    cardTag: 'Smart shopping tools',
    cardHeadline: 'Picture search & 5% drop watch',
    cardDetail:
      'Useful when fashion items or accessories are listed under different names across stores.',
    accentBg: 'bg-[#FDF0EC]',
    accentBorder: 'border-[#F2D4CA]',
    accentText: 'text-[#7C3A32]',
    highlights: [
      'Upload any screenshot to match identical listings across Indian stores',
      'Inspect 6-month price history whenever you select a category or product',
      'Save local price-drop alerts directly in your browser',
    ],
  },
];

export function HeroSection() {
  const [activeStep, setActiveStep] = useState('browse');
  const currentDemo = DEMO_STEPS.find((s) => s.id === activeStep) || DEMO_STEPS[0];

  return (
    <section id="top" className="relative pt-10 pb-16 lg:pt-14 lg:pb-20">
      <div className="max-w-6xl mx-auto px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Hero Column */}
          <div className="lg:col-span-6 flex flex-col justify-center py-2">
            <p className="text-sm font-medium text-[#5A4C73] mb-3">
              Indian Retail Price Comparison · INR Edition
            </p>

            <h1
              className="font-display font-bold tracking-tight text-[#26212C] leading-[1.08] mb-5 text-balance"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)' }}
            >
              Find the lowest price across Indian online stores.
            </h1>

            <p className="text-base text-[#5E566A] leading-relaxed max-w-xl mb-8">
              NetCheapest India compares live prices in Rupees across Indian e-commerce websites,
              matches products visually by screenshot, shows historical price trends when you select
              an item, and alerts you when a price drops below your target.
            </p>

            {/* Primary Navigation Shortcuts */}
            <div className="flex flex-wrap items-center gap-3">
              <a
                href="#visual-search"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#2E7D63] hover:bg-[#23634E] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Camera className="w-4 h-4" />
                Search by Picture
              </a>
              <a
                href="#categories"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#F3EFFB] hover:bg-[#E7DFF7] text-[#453563] text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <ShoppingBag className="w-4 h-4" />
                Browse Categories
              </a>
            </div>
          </div>

          {/* Right Column: How NetCheapest Works Interactive Demo */}
          <div className="lg:col-span-6 flex flex-col">
            <div className="rounded-[28px] bg-gradient-to-br from-[#EFEAF9] via-[#EAF5F1] to-[#FBF0EC] p-5 sm:p-6 border border-[#E7E0EF] flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 px-1">
                <span className="text-xs font-semibold text-[#4D3F68]">
                  How NetCheapest Works · Interactive Demo
                </span>
                <span className="text-xs text-[#6B617C]">3 simple steps</span>
              </div>

              <div className="bg-white rounded-2xl border border-[#EAE4EE] shadow-[0_18px_40px_-18px_rgba(62,48,86,0.16)] overflow-hidden flex flex-col">
                {/* Demo Header — stacked cleanly so brand name and step tabs never crowd or truncate */}
                <div className="px-5 py-4 bg-[#FAF8FC] border-b border-[#EFEAF3] space-y-3.5">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#DDF2E8] to-[#E7DFF7] text-[#1D5E47] font-display font-bold text-base flex items-center justify-center shrink-0">
                      ₹
                    </div>
                    <div>
                      <p className="text-sm font-bold text-[#26212C] leading-tight">
                        NetCheapest India
                      </p>
                      <p className="text-xs text-[#756B84] mt-0.5">
                        Workflow walkthrough across Indian shopping websites
                      </p>
                    </div>
                  </div>

                  {/* Interactive Step Switcher */}
                  <div
                    role="tablist"
                    aria-label="How NetCheapest works demo steps"
                    className="grid grid-cols-3 gap-1.5 p-1 bg-[#F2EEF7] rounded-xl"
                  >
                    {DEMO_STEPS.map((step) => (
                      <button
                        key={step.id}
                        type="button"
                        role="tab"
                        aria-selected={activeStep === step.id}
                        onClick={() => setActiveStep(step.id)}
                        className={`px-2.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer text-center ${
                          activeStep === step.id
                            ? 'bg-white text-[#26212C] shadow-xs'
                            : 'text-[#6A607A] hover:text-[#26212C]'
                        }`}
                      >
                        {step.tab}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Demo Body */}
                <div className="p-5 sm:p-6 flex flex-col justify-between gap-5">
                  <div>
                    <p className="text-xs font-semibold text-[#6B617C] mb-1.5">
                      {currentDemo.stepLabel}
                    </p>
                    <h2 className="font-display text-xl font-bold text-[#26212C] leading-snug mb-2.5">
                      {currentDemo.title}
                    </h2>
                    <p className="text-sm text-[#5E566A] leading-relaxed mb-4">
                      {currentDemo.summary}
                    </p>

                    {/* Visual Callout inside Demo */}
                    <div
                      className={`rounded-xl p-4 border mb-4 ${currentDemo.accentBg} ${currentDemo.accentBorder}`}
                    >
                      <div className="flex items-start gap-2 mb-1">
                        {activeStep === 'browse' && (
                          <ShoppingBag
                            className={`w-4 h-4 shrink-0 mt-0.5 ${currentDemo.accentText}`}
                          />
                        )}
                        {activeStep === 'compare' && (
                          <TrendingDown
                            className={`w-4 h-4 shrink-0 mt-0.5 ${currentDemo.accentText}`}
                          />
                        )}
                        {activeStep === 'lens' && (
                          <Bell
                            className={`w-4 h-4 shrink-0 mt-0.5 ${currentDemo.accentText}`}
                          />
                        )}
                        <p className={`text-xs font-bold leading-snug ${currentDemo.accentText}`}>
                          {currentDemo.cardHeadline}
                        </p>
                      </div>
                      <p className="text-xs text-[#4F475C] leading-relaxed">
                        {currentDemo.cardDetail}
                      </p>
                    </div>

                    {/* Key Points */}
                    <ul className="space-y-2.5">
                      {currentDemo.highlights.map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-2.5 text-xs sm:text-[13px] text-[#3F374A] leading-relaxed"
                        >
                          <CheckCircle2 className="w-4 h-4 text-[#2E7D63] shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Step Navigation Footer */}
                  <div className="pt-3.5 border-t border-[#F1ECF4] flex items-center justify-between gap-3">
                    <span className="text-xs text-[#756B84]">
                      Click tabs above to preview each step
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const order = ['browse', 'compare', 'lens'];
                        const next = order[(order.indexOf(activeStep) + 1) % order.length];
                        setActiveStep(next);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#F3EFFB] hover:bg-[#E7DFF7] text-[#453563] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Next step →
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
