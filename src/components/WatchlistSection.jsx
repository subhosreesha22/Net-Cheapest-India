import { useState } from 'react';
import { BellRing, ExternalLink, RefreshCw, Trash2 } from 'lucide-react';
import { formatINR, parseINRPrice } from '../engine/netcheapestEngine.js';

export function WatchlistSection({
  trackers,
  onRemoveTracker,
  onUpdateTarget,
  onCheckAllPrices,
}) {
  const [editingId, setEditingId] = useState(null);
  const [editValue, setEditValue] = useState('');

  const startEdit = (tracker) => {
    setEditingId(tracker.id);
    setEditValue(String(tracker.targetPrice));
  };

  const commitEdit = (id) => {
    const val = parseINRPrice(editValue);
    if (val > 0) {
      onUpdateTarget(id, val);
    }
    setEditingId(null);
  };

  return (
    <section id="watchlist" className="py-14 border-t border-[#ECE6EE]">
      <div className="max-w-6xl mx-auto px-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-sm font-medium text-[#5A4C73] mb-1">
              Saved Locally in Your Browser
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#26212C] tracking-tight">
              Your Price Drop Watchlist
            </h2>
          </div>

          {trackers.length > 0 && (
            <button
              type="button"
              onClick={onCheckAllPrices}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#EAF7F1] hover:bg-[#D9EFE4] text-[#1A5943] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Check Watchlist Now
            </button>
          )}
        </div>

        {trackers.length === 0 ? (
          <div className="soft-card rounded-3xl p-8 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#FDF0EC] text-[#8A443A] flex items-center justify-center mx-auto mb-3">
              <BellRing className="w-5 h-5" />
            </div>
            <h3 className="font-display text-lg font-semibold text-[#26212C] mb-1.5">
              No tracked products yet
            </h3>
            <p className="text-sm text-[#6E647D] max-w-md mx-auto leading-relaxed">
              Search a product or select a category above and click Track Price to save a target
              Rupee drop alert here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {trackers.map((tracker) => {
              const isDealHit =
                tracker.lowestPrice <= tracker.targetPrice || tracker.alertTriggered;
              return (
                <div
                  key={tracker.id}
                  className={`soft-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    isDealHit ? 'bg-[#F2FBF6] border-[#CBEBD9]' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[#736982] mb-1">
                      Added {tracker.createdAt} ·{' '}
                      <span
                        className={`font-semibold ${
                          isDealHit ? 'text-[#1A634A]' : 'text-[#5A4C73]'
                        }`}
                      >
                        {isDealHit ? 'Target reached' : 'Monitoring price'}
                      </span>
                    </p>
                    <h3 className="font-display text-base font-semibold text-[#26212C] truncate">
                      {tracker.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-2.5 text-xs">
                      <span className="text-[#5E566A] font-mono tabular-nums">
                        Lowest now:{' '}
                        <strong className="text-[#26212C]">
                          {formatINR(tracker.lowestPrice)}
                        </strong>
                      </span>

                      {editingId === tracker.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitEdit(tracker.id);
                            }}
                            aria-label="Edit target price"
                            className="w-24 px-2 py-1 rounded-lg border border-[#C9BCDD] bg-white font-mono text-xs text-[#26212C]"
                          />
                          <button
                            type="button"
                            onClick={() => commitEdit(tracker.id)}
                            className="px-2.5 py-1 rounded-lg bg-[#2E7D63] text-white font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startEdit(tracker)}
                          className="text-[#5A4C73] hover:text-[#26212C] underline underline-offset-4 font-mono tabular-nums cursor-pointer"
                        >
                          Target: {formatINR(tracker.targetPrice)} (Edit)
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={tracker.url}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3.5 py-2 rounded-xl bg-[#F3EFFB] hover:bg-[#E7DFF7] text-[#453563] text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      Open Deal
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onRemoveTracker(tracker.id)}
                      aria-label={`Remove ${tracker.title} from watchlist`}
                      className="p-2 rounded-xl bg-[#FDF0EC] hover:bg-[#F9DDD4] text-[#8A443A] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
