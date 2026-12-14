import { useEffect, useState } from 'react';
import { formatINR } from './engine/netcheapestEngine.js';
import { downloadExtensionZip } from './engine/extensionPackager.js';
import { Header } from './components/Header.jsx';
import { HeroSection } from './components/HeroSection.jsx';
import { VisualSearchSection } from './components/VisualSearchSection.jsx';
import { CatalogSection } from './components/CatalogSection.jsx';
import { ComparisonDetail } from './components/ComparisonDetail.jsx';
import { WatchlistSection } from './components/WatchlistSection.jsx';
import { InstallSection } from './components/InstallSection.jsx';

const STORAGE_TRACKERS_KEY = 'netcheapest_price_trackers_v2';

function loadInitialTrackers() {
  try {
    const raw = localStorage.getItem(STORAGE_TRACKERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return [];
}

function notifyBrowserIfAllowed(title, body) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
    } catch {
      // Ignore restricted notification errors
    }
  }
}

export default function App() {
  const [selectedCategoryId, setSelectedCategoryId] = useState(null);
  const [selectedProductId, setSelectedProductId] = useState(null);
  const [comparison, setComparison] = useState(null);
  const [isComparing, setIsComparing] = useState(false);
  const [compareError, setCompareError] = useState('');
  const [trackers, setTrackers] = useState(loadInitialTrackers);
  const [toastMessage, setToastMessage] = useState(null);
  const [isDownloadingExtension, setIsDownloadingExtension] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TRACKERS_KEY, JSON.stringify(trackers));
    } catch {
      // Ignore storage write errors
    }
  }, [trackers]);

  const showToast = (msg) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4000);
  };

  const handleSelectCategory = (categoryId) => {
    setSelectedCategoryId(categoryId);
    if (!categoryId) {
      setSelectedProductId(null);
      setComparison(null);
      setCompareError('');
    }
  };

  const runLiveProductComparison = async ({
    title,
    brand = '',
    category = 'Shopping',
    referencePrice = 0,
    productId = null,
    forceRefresh = false,
  }) => {
    setIsComparing(true);
    setCompareError('');
    setComparison({
      product: {
        id: productId || `live-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}`,
        title,
        brand: brand || title.split(' ')[0] || '',
        category,
        image: '',
        currentPrice: referencePrice,
        siteId: 'loading',
        siteName: 'Indian Stores',
        url: '',
      },
      stores: [],
      unverifiedOffers: [],
      unavailableStores: [],
      checkedStores: [],
      failedStores: [],
      lowestPrice: referencePrice,
      lowestStore: '',
      lowestStoreId: '',
      lowestStoreUrl: '',
      highestPrice: referencePrice,
      averagePrice: referencePrice,
      potentialSavings: 0,
      savingsPercent: 0,
      isCurrentBest: false,
      history: [],
      allTimeLow: referencePrice,
      allTimeHigh: referencePrice,
      isLoadingDirectPages: true,
    });

    setTimeout(() => {
      document.getElementById('compare')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);

    try {
      const res = await fetch('/api/compare-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, brand, category, referencePrice, forceRefresh }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        throw new Error(data?.error || 'Could not load direct product pages right now.');
      }
      if (productId) {
        data.product.id = productId;
      }
      setComparison(data);
    } catch (err) {
      setCompareError(
        err instanceof Error ? err.message : 'Could not load direct product pages right now.'
      );
      setComparison((prev) => (prev ? { ...prev, isLoadingDirectPages: false } : null));
    } finally {
      setIsComparing(false);
    }
  };

  const handleToggleProduct = (product, categoryName) => {
    if (selectedProductId === product.id) {
      setSelectedProductId(null);
      setComparison(null);
      setCompareError('');
      return;
    }

    setSelectedProductId(product.id);
    runLiveProductComparison({
      title: product.title,
      brand: product.brand,
      category: categoryName,
      referencePrice: product.referencePrice,
      productId: product.id,
    });
  };

  const handleDeselectComparison = () => {
    setSelectedProductId(null);
    setComparison(null);
    setCompareError('');
  };

  const handleRefreshComparison = () => {
    if (!comparison || !comparison.product || !comparison.product.title) return;
    runLiveProductComparison({
      title: comparison.product.title,
      brand: comparison.product.brand || '',
      category: comparison.product.category || 'Shopping',
      referencePrice: comparison.product.currentPrice || 0,
      productId: selectedProductId || comparison.product.id,
      forceRefresh: true,
    });
  };

  const handleSimulateStoreChange = (storeId) => {
    if (!comparison || !comparison.stores || comparison.stores.length === 0) return;
    const chosen = comparison.stores.find((s) => s.storeId === storeId);
    if (!chosen) return;
    const lowest = comparison.stores[0];
    const savings = Math.max(0, chosen.price - lowest.price);
    const pct = chosen.price > 0 ? Math.round((savings / chosen.price) * 100) : 0;
    setComparison({
      ...comparison,
      product: {
        ...comparison.product,
        currentPrice: chosen.price,
        siteId: chosen.storeId,
        siteName: chosen.storeName,
        url: chosen.url,
      },
      potentialSavings: savings,
      savingsPercent: pct,
      isCurrentBest: chosen.storeId === lowest.storeId || savings === 0,
    });
  };

  const handleCreateAlert = (comp, customTarget) => {
    const targetPrice = customTarget || Math.round(comp.lowestPrice * 0.95);
    const alertTriggered = comp.lowestPrice <= targetPrice;

    const newTracker = {
      id: `watch_${Date.now()}`,
      productId: comp.product.id,
      title: comp.product.title,
      currentPrice: comp.product.currentPrice,
      lowestPrice: comp.lowestPrice,
      lowestStore: comp.lowestStore,
      targetPrice,
      image: comp.product.image,
      siteName: comp.product.siteName,
      url: comp.lowestStoreUrl,
      createdAt: new Date().toLocaleDateString('en-IN'),
      alertTriggered,
      lastAlertDate: alertTriggered ? new Date().toISOString() : undefined,
    };

    setTrackers((prev) => {
      const withoutDup = prev.filter((item) => item.productId !== comp.product.id);
      return [newTracker, ...withoutDup];
    });

    if (alertTriggered) {
      notifyBrowserIfAllowed(
        `Price Drop Alert: ${comp.product.title}`,
        `Now ${formatINR(comp.lowestPrice)} on ${comp.lowestStore || 'Indian Store'}`
      );
    }

    showToast(`Price drop alert saved for ${comp.product.title} at ${formatINR(targetPrice)}.`);
  };

  const handleRemoveTracker = (id) => {
    setTrackers((prev) => prev.filter((item) => item.id !== id));
    showToast('Removed item from your watchlist.');
  };

  const handleUpdateTarget = (id, targetPrice) => {
    setTrackers((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              targetPrice,
              alertTriggered: item.lowestPrice <= targetPrice,
            }
          : item
      )
    );
    showToast(`Updated target price to ${formatINR(targetPrice)}.`);
  };

  const handleCheckAllPrices = async () => {
    if (!trackers.length) return;
    let hitCount = 0;
    const updated = await Promise.all(
      trackers.map(async (item) => {
        try {
          const res = await fetch('/api/compare-product', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: item.title,
              referencePrice: item.currentPrice || item.lowestPrice || 0,
              forceRefresh: true,
            }),
          });
          const comp = await res.json().catch(() => null);
          if (!res.ok || !comp || !comp.lowestPrice || !(comp.stores?.length > 0)) {
            return item;
          }
          const reached = comp.lowestPrice <= item.targetPrice;
          if (reached) {
            hitCount += 1;
            notifyBrowserIfAllowed(
              `Price Drop Alert: ${item.title}`,
              `Now ${formatINR(comp.lowestPrice)} on ${comp.lowestStore}`
            );
          }
          return {
            ...item,
            lowestPrice: comp.lowestPrice,
            lowestStore: comp.lowestStore,
            url: comp.lowestStoreUrl || item.url,
            alertTriggered: reached,
            lastAlertDate: reached ? new Date().toISOString() : item.lastAlertDate,
          };
        } catch {
          return item;
        }
      })
    );
    setTrackers(updated);

    showToast(
      hitCount > 0
        ? `Watchlist checked: ${hitCount} tracked ${hitCount === 1 ? 'item has' : 'items have'} reached your target price.`
        : 'Watchlist checked against live verified store prices.'
    );
  };

  const handleDownloadExtension = async () => {
    if (isDownloadingExtension) return;
    setIsDownloadingExtension(true);
    try {
      await downloadExtensionZip();
      showToast(
        'Downloaded netcheapest-india-extension.zip — unzip and load it in Chrome extensions.'
      );
    } catch {
      showToast('Could not generate extension archive. Please try again.');
    } finally {
      setIsDownloadingExtension(false);
    }
  };

  const handleJumpToInstall = () => {
    document.getElementById('extension')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F6] text-[#26212C]">
      <Header onJumpToInstall={handleJumpToInstall} />

      <main className="flex-1">
        <HeroSection />

        <VisualSearchSection />

        <CatalogSection
          selectedCategoryId={selectedCategoryId}
          selectedProductId={selectedProductId}
          onSelectCategory={handleSelectCategory}
          onToggleProduct={handleToggleProduct}
        />

        {comparison && (
          <ComparisonDetail
            comparison={comparison}
            isLoading={isComparing}
            errorMessage={compareError}
            onSimulateStoreChange={handleSimulateStoreChange}
            onRefreshPrices={handleRefreshComparison}
            onCreateAlert={handleCreateAlert}
            onDeselect={handleDeselectComparison}
          />
        )}

        <WatchlistSection
          trackers={trackers}
          onRemoveTracker={handleRemoveTracker}
          onUpdateTarget={handleUpdateTarget}
          onCheckAllPrices={handleCheckAllPrices}
        />

        <InstallSection
          onDownloadExtension={handleDownloadExtension}
          isDownloading={isDownloadingExtension}
        />
      </main>

      <footer className="border-t border-[#EAE4EC] bg-[#F6F2F7]/60 py-8 mt-8">
        <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6E647D]">
          <div className="flex items-center gap-3">
            <span className="font-display font-bold text-sm text-[#26212C]">
              NetCheapest India
            </span>
            <span aria-hidden="true">·</span>
            <span>Price Comparison Site</span>
          </div>

          <div className="flex items-center gap-6">
            <a href="#visual-search" className="hover:text-[#26212C] transition-colors">
              Picture Search
            </a>
            <a href="#categories" className="hover:text-[#26212C] transition-colors">
              Categories
            </a>
            <a href="#watchlist" className="hover:text-[#26212C] transition-colors">
              Watchlist
            </a>
            <a href="#extension" className="hover:text-[#26212C] transition-colors">
              Download Extension
            </a>
          </div>
        </div>
      </footer>

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-6 z-50 max-w-sm rounded-2xl bg-[#EAF7F1] border border-[#BFE4D1] px-4 py-3 text-xs font-semibold text-[#174D3B] shadow-[0_14px_32px_-12px_rgba(23,77,59,0.28)]"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
