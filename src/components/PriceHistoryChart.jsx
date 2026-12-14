import { useState } from 'react';
import { formatINR } from '../engine/netcheapestEngine.js';

export function PriceHistoryChart({
  history,
  allTimeLow,
  allTimeHigh,
  averagePrice,
  compact = false,
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  if (!history.length) return null;

  const width = compact ? 320 : 460;
  const height = compact ? 132 : 176;
  const padX = 24;
  const padY = 20;

  const prices = history.map((h) => h.price);
  const minVal = Math.min(...prices) * 0.96;
  const maxVal = Math.max(...prices) * 1.03;
  const range = Math.max(1, maxVal - minVal);

  const coords = history.map((point, idx) => {
    const x =
      history.length === 1
        ? width / 2
        : padX + (idx / (history.length - 1)) * (width - padX * 2);
    const y =
      height - padY - ((point.price - minVal) / range) * (height - padY * 2);
    return { x, y, ...point };
  });

  const linePath = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`;

  const activePoint =
    hoveredIdx !== null ? coords[hoveredIdx] : coords[coords.length - 1];

  return (
    <div className="w-full">
      <div className="flex items-baseline justify-between gap-4 mb-3">
        <div>
          <p className="text-xs font-medium text-[#6C6378]">
            {hoveredIdx !== null ? `${activePoint.month} recorded price` : 'Genuine INR price trend'}
          </p>
          <p className="text-lg font-bold text-[#26212C] font-mono tabular-nums">
            {formatINR(activePoint.price)}
          </p>
        </div>
        <p className="text-xs text-[#6C6378] tabular-nums">
          Low {formatINR(allTimeLow)} · High {formatINR(allTimeHigh)}
        </p>
      </div>

      <div className="rounded-2xl bg-[#F6F2FA] border border-[#EAE2F3] p-3">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label="Six month Indian Rupee price history graph"
        >
          <defs>
            <linearGradient id="priceCurveFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#9D85D1" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#A9DEC9" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0.25, 0.5, 0.75].map((ratio) => {
            const gy = padY + ratio * (height - padY * 2);
            return (
              <line
                key={ratio}
                x1={padX}
                y1={gy}
                x2={width - padX}
                y2={gy}
                stroke="#E4DCF0"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
            );
          })}

          <path d={areaPath} fill="url(#priceCurveFill)" />
          <path
            d={linePath}
            fill="none"
            stroke="#6C569B"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {coords.map((pt, idx) => {
            const isActive = hoveredIdx === idx || (hoveredIdx === null && idx === coords.length - 1);
            const isLowest = pt.price === Math.min(...prices);
            return (
              <g
                key={pt.id ?? `${pt.month}-${idx}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isActive ? 5.5 : 3.8}
                  fill={isLowest ? '#2E7D63' : '#FFFFFF'}
                  stroke={isLowest ? '#2E7D63' : '#6C569B'}
                  strokeWidth="2.2"
                />
                <text
                  x={pt.x}
                  y={height - 2}
                  textAnchor="middle"
                  className="fill-[#746A82] text-[10px] font-medium"
                >
                  {pt.month}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {!compact && (
        <div className="grid grid-cols-3 gap-3 mt-4">
          <div className="rounded-xl bg-[#EAF7F1] px-3.5 py-2.5">
            <p className="text-xs text-[#2B6651]">All-time low</p>
            <p className="text-sm font-bold text-[#174D3B] font-mono tabular-nums mt-0.5">
              {formatINR(allTimeLow)}
            </p>
          </div>
          <div className="rounded-xl bg-[#F3EFFB] px-3.5 py-2.5">
            <p className="text-xs text-[#544374]">Typical average</p>
            <p className="text-sm font-bold text-[#362851] font-mono tabular-nums mt-0.5">
              {formatINR(averagePrice)}
            </p>
          </div>
          <div className="rounded-xl bg-[#FDF0EC] px-3.5 py-2.5">
            <p className="text-xs text-[#80443B]">All-time high</p>
            <p className="text-sm font-bold text-[#612C24] font-mono tabular-nums mt-0.5">
              {formatINR(allTimeHigh)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
