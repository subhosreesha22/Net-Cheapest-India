/**
 * NetCheapest Content Script (India / INR Edition)
 */

(function () {
  let detectedProduct = null;
  let comparisonResult = null;

  function runProductAnalysis() {
    if (!window.NetCheapestDetector || !window.NetCheapestDetector.isShoppingSite()) {
      return;
    }

    const product = window.NetCheapestDetector.detectProduct();
    if (!product || !product.title || product.title.length < 3) return;

    detectedProduct = product;

    if (window.NetCheapestEngine) {
      comparisonResult = window.NetCheapestEngine.compareProductPrices(product);

      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({
          activeProduct: product,
          activeComparison: comparisonResult,
          lastUpdated: new Date().toISOString()
        });
      }

      if (comparisonResult) {
        injectFloatingBadge(comparisonResult);
      }
    }
  }

  function injectFloatingBadge(data) {
    if (document.getElementById('netcheapest-floating-badge')) return;

    const badgeContainer = document.createElement('div');
    badgeContainer.id = 'netcheapest-floating-badge';

    const fmt = window.NetCheapestEngine ? window.NetCheapestEngine.formatINR : (v => `₹${v}`);
    
    let titleText = `🔥 Cheaper at ${data.lowestStore}`;
    let mainPriceText = fmt(data.lowestPrice);
    let subText = `vs ${fmt(data.product.currentPrice)} here · <strong>Save ${fmt(data.potentialSavings)} (${data.savingsPercent}%)</strong>`;

    if (data.isCurrentBest) {
      titleText = `🏆 Best Price Available Here!`;
      mainPriceText = fmt(data.product.currentPrice);
      subText = `Lowest price available on <strong>${data.product.siteName}</strong>`;
    }

    badgeContainer.innerHTML = `
      <div class="nc-badge-card" id="nc-badge-trigger">
        <div class="nc-badge-icon">₹</div>
        <div class="nc-badge-content">
          <div class="nc-badge-title">
            <span>${titleText}</span>
          </div>
          <div class="nc-badge-main">${mainPriceText}</div>
          <div class="nc-badge-sub">${subText}</div>
        </div>
        <div class="nc-badge-actions">
          <button class="nc-badge-notify-btn" id="nc-quick-notify-btn" title="Notify when price drops">🔔 Alert</button>
          <button class="nc-badge-close" id="nc-badge-close-btn" title="Dismiss">&times;</button>
        </div>
      </div>
    `;

    document.body.appendChild(badgeContainer);

    document.getElementById('nc-badge-close-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      badgeContainer.remove();
    });

    document.getElementById('nc-quick-notify-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      createPriceDropWatch(data.product, data.lowestPrice);
    });

    document.getElementById('nc-badge-trigger').addEventListener('click', () => {
      showComparisonModal(data);
    });
  }

  function showComparisonModal(data) {
    if (document.getElementById('netcheapest-modal-overlay')) return;

    const fmt = window.NetCheapestEngine ? window.NetCheapestEngine.formatINR : (v => `₹${v}`);
    const modalOverlay = document.createElement('div');
    modalOverlay.id = 'netcheapest-modal-overlay';

    const storeRowsHtml = data.stores.map(s => `
      <div class="nc-store-row ${s.price === data.lowestPrice ? 'nc-lowest' : ''}">
        <div>
          <div class="nc-store-name">${s.storeName} ${s.price === data.lowestPrice ? '🏆 Best Deal' : ''}</div>
          <div class="nc-store-ship">${s.shippingCost === 0 ? 'FREE Shipping' : `+${fmt(s.shippingCost)} delivery`} · ${s.deliveryTime}</div>
        </div>
        <div class="nc-store-price-col">
          <div class="nc-store-price">${fmt(s.price)}</div>
        </div>
      </div>
    `).join('');

    let bannerLabel = `Cheapest at ${data.lowestStore}`;
    let bannerPrice = fmt(data.lowestPrice);
    let bannerSub = `You Save ${fmt(data.potentialSavings)} (${data.savingsPercent}%)`;
    let buyBtnText = `Buy Deal ↗`;
    let buyBtnLink = data.lowestStoreUrl; // DIRECT CAPTURED PRODUCT DETAIL URL

    if (data.isCurrentBest) {
      bannerLabel = `Current Site Has Best Price Available!`;
      bannerPrice = fmt(data.product.currentPrice);
      bannerSub = `Already the cheapest option on ${data.product.siteName}`;
      buyBtnText = `Current Deal ✓`;
      buyBtnLink = data.product.url || '#';
    }

    modalOverlay.innerHTML = `
      <div class="nc-modal-card">
        <div class="nc-modal-header">
          <div class="nc-modal-brand">
            <span>🏷️ NetCheapest India</span>
          </div>
          <button class="nc-modal-close-btn" id="nc-modal-close">&times;</button>
        </div>

        <div style="font-size: 13px; color: #94a3b8; margin-bottom: 12px; font-weight: 500;">
          Comparing prices for: <strong style="color: #ffffff;">${data.product.title.substring(0, 65)}...</strong>
        </div>

        <div class="nc-deal-box">
          <div class="nc-deal-left">
            <span class="nc-deal-label">${bannerLabel}</span>
            <span class="nc-deal-price">${bannerPrice}</span>
            <span class="nc-deal-savings">${bannerSub}</span>
          </div>
          <div class="nc-btn-group">
            <a href="${buyBtnLink}" target="_blank" class="nc-buy-btn">${buyBtnText}</a>
            <button class="nc-notify-quick-btn" id="nc-modal-notify-btn">🔔 Notify Price Drop</button>
          </div>
        </div>

        <div style="font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 800; margin-bottom: 8px;">
          All Stores Compared (${data.stores.length})
        </div>

        <div class="nc-store-list">
          ${storeRowsHtml}
        </div>
      </div>
    `;

    document.body.appendChild(modalOverlay);

    document.getElementById('nc-modal-close').addEventListener('click', () => {
      modalOverlay.remove();
    });

    document.getElementById('nc-modal-notify-btn').addEventListener('click', () => {
      createPriceDropWatch(data.product, data.lowestPrice);
    });

    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) {
        modalOverlay.remove();
      }
    });
  }

  function createPriceDropWatch(product, currentLowest) {
    const targetPrice = Math.round(currentLowest * 0.95);
    const tracker = {
      id: 'watch_' + Date.now(),
      title: product.title,
      currentPrice: product.currentPrice || currentLowest,
      targetPrice: targetPrice,
      image: product.image,
      siteName: product.siteName,
      url: product.url,
      createdAt: new Date().toLocaleDateString('en-IN')
    };

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['priceTrackers'], (res) => {
        const list = res.priceTrackers || [];
        list.unshift(tracker);
        chrome.storage.local.set({ priceTrackers: list }, () => {
          showToast(`🔔 Price Drop Alert set! We will notify you when price drops below ${window.NetCheapestEngine.formatINR(targetPrice)}.`);
        });
      });
    } else {
      showToast(`🔔 Price Drop Alert set for ${window.NetCheapestEngine.formatINR(targetPrice)}!`);
    }
  }

  function showToast(msg) {
    const existing = document.querySelector('.nc-toast-alert');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'nc-toast-alert';
    toast.textContent = msg;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.remove();
    }, 4000);
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if (request.action === 'GET_PRODUCT_DETAILS') {
        if (!detectedProduct) runProductAnalysis();
        sendResponse({
          product: detectedProduct,
          comparison: comparisonResult
        });
      }
      return true;
    });
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(runProductAnalysis, 1000);
  } else {
    window.addEventListener('DOMContentLoaded', () => setTimeout(runProductAnalysis, 1000));
  }
})();
