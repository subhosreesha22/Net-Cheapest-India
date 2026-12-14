import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';

const STEPS = [
  {
    num: '01',
    title: 'Download & Unzip Package',
    description:
      'Click Download Extension (.zip) below and extract the folder on your computer.',
    surface: '#EAF7F1',
    accentText: '#1A5943',
  },
  {
    num: '02',
    title: 'Load Unpacked in Chrome',
    description:
      'Open chrome://extensions in Chrome, turn on Developer Mode in the top-right corner, click Load Unpacked, and select the extracted folder.',
    surface: '#F3EFFB',
    accentText: '#493373',
  },
  {
    num: '03',
    title: 'Shop Across Indian Stores',
    description:
      'Open any individual product page on an Indian shopping website and click the NetCheapest icon to check lower prices or search visually on Google Lens.',
    surface: '#FDF0EC',
    accentText: '#7D3B26',
  },
];

export function InstallSection({ onDownloadExtension, isDownloading }) {
  const [copiedChromeUrl, setCopiedChromeUrl] = useState(false);

  const handleCopyChromeUrl = () => {
    navigator.clipboard?.writeText('chrome://extensions').catch(() => {});
    setCopiedChromeUrl(true);
    setTimeout(() => setCopiedChromeUrl(false), 2200);
  };

  return (
    <section id="extension" className="py-16 border-t border-[#ECE6EE]">
      <div className="max-w-6xl mx-auto px-6">
        <div className="rounded-[28px] bg-gradient-to-br from-[#F4EFFB] via-[#EFF8F4] to-[#FDF2EE] border border-[#E6DFEE] p-7 sm:p-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-9">
            <div>
              <p className="text-sm font-medium text-[#5A4C73] mb-1.5">
                Chrome Extension
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#26212C] tracking-tight">
                Download NetCheapest for Chrome
              </h2>
              <p className="text-sm text-[#5E566A] mt-2 max-w-xl leading-relaxed">
                Install the extension on your computer in three quick steps to compare exact
                products while you browse Indian shopping websites.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 self-start md:self-auto">
              <button
                type="button"
                onClick={handleCopyChromeUrl}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#E5DCEB] hover:border-[#CBBCE0] text-xs font-semibold text-[#3C334A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedChromeUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#2E7D63]" />
                    Copied chrome://extensions
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#6D6280]" />
                    Copy chrome://extensions
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onDownloadExtension}
                disabled={isDownloading}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2E7D63] hover:bg-[#23634E] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              >
                <Download className="w-4 h-4" />
                {isDownloading ? 'Packaging ZIP...' : 'Download Extension (.zip)'}
              </button>
            </div>
          </div>

          {/* 3-Step Setup Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {STEPS.map((step) => (
              <div
                key={step.num}
                className="rounded-3xl p-6 border border-[#ECE6EE] bg-white/90"
              >
                <span
                  className="font-mono text-xs font-semibold tracking-wider inline-block px-2.5 py-1 rounded-lg mb-3"
                  style={{ backgroundColor: step.surface, color: step.accentText }}
                >
                  {step.num}
                </span>
                <h3 className="font-display text-lg font-bold text-[#26212C] mb-2">
                  {step.title}
                </h3>
                <p className="text-sm text-[#4F475C] leading-relaxed">{step.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
