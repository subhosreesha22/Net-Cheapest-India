import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, ExternalLink, Loader2, RefreshCw, X } from 'lucide-react';
import { formatINR, parseINRPrice } from '../engine/netcheapestEngine.js';
import { PriceHistoryChart } from './PriceHistoryChart.jsx';

export function ComparisonDetail({
  comparison,
  isLoading,
  errorMessage,
  onSimulateStoreChange,
  onRefreshPrices,
  onCreateAlert,
  onDeselect,
}) {
  const defaultTarget = Math.round((comparison.lowestPrice || 0) * 0.95);
  const [targetInput, setTargetInput] = useState(String(defaultTarget));

  useEffect(() => {
    setTargetInput(String(Math.round((comparison.lowestPrice || 0) * 0.95)));
  }, [comparison.product.id, comparison.lowestPrice]);

  const handleSaveAlert = (e) => {
    e.preventDefault();
    const parsed = parseINRPrice(targetInput);
    onCreateAlert(comparison, parsed > 0 ? parsed : defaultTarget);
  };

  const loadingLive = Boolean(isLoading || comparison.isLoadingDirectPages);
  const genuineHistory = Array.isArray(comparison.history) ? comparison.history : [];

  return (
    <section id="compare" className="py-14 border-t border-[#ECE6EE]">
      <div className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-sm font-medium text-[#5A4C73] mb-1.5">
              Selected Product Analysis · {comparison.product.category}
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#26212C] tracking-tight">
              {comparison.product.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto">
            {onRefreshPrices && (
              <button
                type="button"
                onClick={onRefreshPrices}
                disabled={loadingLive}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F3EFFB] hover:bg-[#E7DFF7] disabled:opacity-60 text-[#453563] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingLive ? 'animate-spin' : ''}`} />
                Refresh Prices
              </button>
            )}
            <button
              type="button"
              onClick={onDeselect}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FDF0EC] hover:bg-[#F9E1D9] text-[#7C3A32] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Deselect
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Direct Individual Product Page Comparison Table */}
          <div className="lg:col-span-7 soft-card rounded-3xl p-6 sm:p-7">
            {loadingLive ? (
              <div className="py-10 text-center space-y-3">
                <div className="w-11 h-11 rounded-2xl bg-[#EAF7F1] text-[#2E7D63] flex items-center justify-center mx-auto">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
                <p className="font-display text-base font-bold text-[#26212C]">
                  Finding direct product pages across Indian stores...
                </p>
                <p className="text-xs text-[#6E647D] max-w-md mx-auto">
                  Locating exact individual product pages (not search catalogs) and comparing live
                  selling prices from cheapest to highest.
                </p>
              </div>
            ) : (
              <>
                <div className="pb-6 border-b border-[#EFEAF3] flex flex-col gap-4">
                  <div>
                    <p className="text-xs text-[#736982] mb-1">
                      {comparison.product.category} · Direct individual product pages found:{' '}
                      {comparison.stores.length}
                    </p>
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                      <span className="text-3xl font-bold text-[#174D3B] font-mono tabular-nums">
                        {comparison.lowestPrice > 0 ? formatINR(comparison.lowestPrice) : '—'}
                      </span>
                      <span className="text-sm font-medium text-[#2B6651]">
                        {comparison.stores.length === 0
                          ? 'No verified direct product page link returned right now'
                          : comparison.isCurrentBest
                            ? `Lowest verified price among checked stores (${comparison.lowestStore})`
                            : `Lowest verified on ${comparison.lowestStore} · Save ${formatINR(comparison.potentialSavings)} (${comparison.savingsPercent}%)`}
                      </span>
                    </div>
                  </div>

                  {comparison.stores.length > 1 && (
                    <div>
                      <p className="text-xs text-[#756B84] mb-2">Compare from store:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {comparison.stores.map((store) => (
                          <button
                            key={`${store.storeId}-${store.price}`}
                            type="button"
                            onClick={() => onSimulateStoreChange(store.storeId)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              comparison.product.siteId === store.storeId
                                ? 'bg-[#26212C] text-white'
                                : 'bg-[#F5F2F8] text-[#5C5368] hover:bg-[#EAE3F2]'
                            }`}
                          >
                            {store.storeName}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-display text-base font-semibold text-[#26212C]">
                      Direct product pages ({comparison.stores.length})
                    </h3>
                    <span className="text-xs text-[#756B84]">Sorted cheapest to highest</span>
                  </div>

                  {errorMessage && (
                    <div className="mb-4 rounded-2xl bg-[#FDF0EC] border border-[#F2D4CA] p-3.5 text-xs text-[#7C3A32]">
                      {errorMessage}
                    </div>
                  )}

                  {comparison.stores.length === 0 ? (
                    <div className="rounded-2xl bg-[#FAF8FB] border border-[#EFEAF3] p-5 text-xs text-[#61586E] leading-relaxed">
                      We did not show generic search catalogs here because only direct individual
                      product pages are allowed. Try clicking another product or upload a photo in{' '}
                      <a href="#visual-search" className="font-semibold text-[#2E7D63] underline">
                        Picture Search
                      </a>
                      .
                    </div>
                  ) : (
                    <div className="divide-y divide-[#F1ECF4]">
                      {comparison.stores.map((store, idx) => {
                        const isLowest = store.price === comparison.lowestPrice;
                        const isCurrent = store.storeId === comparison.product.siteId;

                        return (
                          <div
                            key={`${store.storeId}-${store.price}-${idx}`}
                            className={`py-4 px-3 -mx-3 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                              isLowest ? 'bg-[#F0FAF5]' : 'hover:bg-[#FAF8FB]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="text-sm font-bold text-[#26212C]">
                                  {store.storeName}
                                </span>
                                {isLowest && (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E6A4E]">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Lowest price
                                  </span>
                                )}
                                {isCurrent && comparison.stores.length > 1 && (
                                  <span className="text-xs text-[#6B5B8E] font-medium">
                                    · Current selection
                                  </span>
                                )}
                              </div>
                              {store.matchedTitle && (
                                <p className="text-xs text-[#3D354A] mt-0.5 line-clamp-1 font-medium">
                                  {store.matchedTitle}
                                </p>
                              )}
                              <p className="text-[11px] text-[#6E647D] mt-0.5 tabular-nums">
                                Direct product page · Delivery {store.deliveryTime}
                              </p>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                              <div className="sm:text-right">
                                <p className="text-lg font-bold text-[#26212C] font-mono tabular-nums">
                                  {formatINR(store.price)}
                                </p>
                                {store.price > comparison.lowestPrice && (
                                  <p className="text-[11px] text-[#8B534B] font-mono tabular-nums">
                                    +{formatINR(store.price - comparison.lowestPrice)} more
                                  </p>
                                )}
                              </div>
                              <a
                                href={store.url}
                                target="_blank"
                                rel="noreferrer"
                                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                                  isLowest
                                    ? 'bg-[#2E7D63] hover:bg-[#23634E] text-white'
                                    : 'bg-[#F3EFFB] hover:bg-[#E7DFF7] text-[#453563]'
                                }`}
                              >
                                {isLowest ? 'Open Product' : 'View Product'}
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {Array.isArray(comparison.unverifiedOffers) && comparison.unverifiedOffers.length > 0 && (
                    <div className="mt-5 pt-4 border-t border-[#F1ECF4]">
                      <p className="text-xs font-semibold text-[#8A443A] mb-2">
                        Unverified listings (excluded from lowest-price calculation)
                      </p>
                      <div className="space-y-2">
                        {comparison.unverifiedOffers.map((item, idx) => (
                          <div
                            key={`unv-${item.storeId || item.storeName}-${idx}`}
                            className="rounded-xl bg-[#FDF6F3] border border-[#F3DDD4] px-3.5 py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#26212C]">
                                {item.storeName}
                                {item.reportedPrice ? ` · Reported ${formatINR(item.reportedPrice)}` : ''}
                              </p>
                              <p className="text-[11px] text-[#7C4E47] line-clamp-1">
                                {item.reason || 'Selling price could not be independently verified'}
                              </p>
                            </div>
                            <span className="text-xs font-semibold text-[#8A443A] whitespace-nowrap shrink-0">
                              Unverified
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {Array.isArray(comparison.unavailableStores) && comparison.unavailableStores.length > 0 && (
                    <div className="mt-5 pt-4 border-t border-[#F1ECF4]">
                      <p className="text-xs font-semibold text-[#6E647D] mb-2">
                        Unavailable listings
                      </p>
                      <div className="space-y-2">
                        {comparison.unavailableStores.map((item, idx) => (
                          <div
                            key={`${item.storeId || item.storeName}-${idx}`}
                            className="rounded-xl bg-[#FAF8FB] border border-[#EFEAF3] px-3.5 py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#26212C]">{item.storeName}</p>
                              {item.matchedTitle && (
                                <p className="text-[11px] text-[#6E647D] line-clamp-1">
                                  {item.matchedTitle}
                                </p>
                              )}
                            </div>
                            <span className="text-xs font-semibold text-[#8A443A] whitespace-nowrap shrink-0">
                              {item.reason || 'Price unavailable'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(Array.isArray(comparison.checkedStores) && comparison.checkedStores.length > 0) ||
                  (Array.isArray(comparison.failedStores) && comparison.failedStores.length > 0) ? (
                    <div className="mt-4 pt-3 border-t border-[#F1ECF4] text-[11px] text-[#6E647D] leading-relaxed">
                      {Array.isArray(comparison.checkedStores) && comparison.checkedStores.length > 0 && (
                        <span>Checked stores: {comparison.checkedStores.join(', ')}</span>
                      )}
                      {Array.isArray(comparison.failedStores) && comparison.failedStores.length > 0 && (
                        <span>
                          {comparison.checkedStores?.length ? ' · ' : ''}
                          Could not access:{' '}
                          {comparison.failedStores.map((f) => f.storeName || f.storeId).join(', ')}
                        </span>
                      )}
                    </div>
                  ) : null}
                </div>
              </>
            )}
          </div>

          {/* Right: Price History + Price Drop Alert Builder */}
          <div className="lg:col-span-5 space-y-6">
            <div className="soft-card rounded-3xl p-6">
              <h3 className="font-display text-lg font-semibold text-[#26212C] mb-1">
                Historical price curve
              </h3>
              <p className="text-xs text-[#6E647D] mb-5">
                Recorded lowest selling prices in Indian Rupees across live checks.
              </p>

              {loadingLive && !genuineHistory.length ? (
                <div className="rounded-2xl bg-[#F6F2FA] border border-[#EAE2F3] p-6 text-center text-xs text-[#6E647D]">
                  Loading recorded price history...
                </div>
              ) : genuineHistory.length >= 2 ? (
                <PriceHistoryChart
                  history={genuineHistory}
                  allTimeLow={comparison.allTimeLow}
                  allTimeHigh={comparison.allTimeHigh}
                  averagePrice={comparison.averagePrice}
                />
              ) : genuineHistory.length === 1 ? (
                <div className="rounded-2xl bg-[#F6F2FA] border border-[#EAE2F3] p-5 text-xs text-[#4F4561] space-y-1.5">
                  <p className="font-semibold text-[#26212C]">
                    Latest recorded price: {formatINR(genuineHistory[0].price)}
                  </p>
                  <p className="text-[#6E647D] leading-relaxed">
                    Captured on {genuineHistory[0].month} from {genuineHistory[0].storeName}. More
                    price points will appear on this curve as scheduled checks track this product.
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl bg-[#F6F2FA] border border-[#EAE2F3] p-5 text-xs text-[#6E647D] leading-relaxed">
                  Price history builds automatically as verified live prices are recorded for this
                  product.
                </div>
              )}
            </div>

            <form
              onSubmit={handleSaveAlert}
              className="rounded-3xl bg-[#FDF3EF] border border-[#F3DDD4] p-6"
            >
              <div className="flex items-center gap-2.5 mb-2">
                <div className="w-8 h-8 rounded-xl bg-white/85 text-[#8A443A] flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4" />
                </div>
                <h3 className="font-display text-lg font-semibold text-[#4B2722]">
                  Set a price drop alert
                </h3>
              </div>
              <p className="text-xs text-[#7C4E47] leading-relaxed mb-4">
                Defaults to 5% below today’s lowest price ({formatINR(defaultTarget)}). Customize
                your target Rupee price below.
              </p>

              <div className="flex gap-2.5">
                <div className="flex-1 bg-white rounded-xl border border-[#ECCFC5] px-3.5 py-2.5 flex items-center gap-2">
                  <span className="text-sm font-mono font-semibold text-[#8A443A]">₹</span>
                  <input
                    type="text"
                    value={targetInput}
                    onChange={(e) => setTargetInput(e.target.value)}
                    aria-label="Target alert price in Rupees"
                    className="w-full bg-transparent text-sm font-mono font-semibold tabular-nums text-[#26212C] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-[#8A443A] hover:bg-[#71352C] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Track Price
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
