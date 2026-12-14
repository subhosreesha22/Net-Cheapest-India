export function Header({ onJumpToInstall }) {
  return (
    <header className="sticky top-0 z-30 bg-[#FAF8F6]/92 backdrop-blur-md border-b border-[#EAE4EC]">
      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
        <a
          href="#top"
          className="font-display text-lg font-bold tracking-tight text-[#26212C] whitespace-nowrap shrink-0 hover:text-[#2E7D63] transition-colors"
        >
          NetCheapest India
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5F576A]">
          <a
            href="#visual-search"
            className="whitespace-nowrap shrink-0 hover:text-[#26212C] transition-colors underline-offset-4 hover:underline decoration-[#C8BFE0]"
          >
            Picture Search
          </a>
          <a
            href="#categories"
            className="whitespace-nowrap shrink-0 hover:text-[#26212C] transition-colors underline-offset-4 hover:underline decoration-[#C8BFE0]"
          >
            Categories
          </a>
          <a
            href="#watchlist"
            className="whitespace-nowrap shrink-0 hover:text-[#26212C] transition-colors underline-offset-4 hover:underline decoration-[#C8BFE0]"
          >
            Watchlist
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onJumpToInstall}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#2E7D63] hover:bg-[#246650] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            Get Extension
          </button>
        </div>
      </div>
    </header>
  );
}
