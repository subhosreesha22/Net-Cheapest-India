/**
 * NetCheapest Background Service Worker - Live Scraping & Verified Product URL Extractor
 */

importScripts('utils/detector.js', 'utils/comparisonEngine.js');

chrome.runtime.onInstalled.addListener(() => {
  console.log('NetCheapest Service Worker Installed.');

  chrome.storage.local.get(['priceTrackers', 'settings'], (res) => {
    if (!res.priceTrackers) {
      chrome.storage.local.set({ priceTrackers: [] });
    }
    if (!res.settings) {
      chrome.storage.local.set({
        settings: {
          autoShowBadge: true,
          notifyPriceDrop: true,
          currency: 'INR'
        }
      });
    }
  });

  chrome.alarms.create('checkPriceWatchList', { periodInMinutes: 30 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'checkPriceWatchList') {
    checkTrackedPrices();
  }
});

function checkTrackedPrices() {
  chrome.storage.local.get(['priceTrackers'], (res) => {
    const trackers = res.priceTrackers || [];
    let updated = false;

    trackers.forEach(item => {
      if (item.title) {
        const comp = NetCheapestEngine.compareProductPrices({
          title: item.title,
          price: item.currentPrice,
          image: item.image,
          url: item.url
        });

        if (comp && comp.lowestPrice <= item.targetPrice && !item.alertTriggered) {
          item.alertTriggered = true;
          item.lastAlertDate = new Date().toISOString();
          updated = true;

          chrome.action.setBadgeText({ text: 'DEAL' });
          chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
        }
      }
    });

    if (updated) {
      chrome.storage.local.set({ priceTrackers: trackers });
    }
  });
}

/**
 * Scrapes store search results and extracts the ACTUAL verified product page URL (/p/itm..., /dp/...)
 * Returns null if no verified product detail URL is found (preventing fallback search page links).
 */
async function resolveExactProductUrl(storeId, cleanQuery) {
  const q = encodeURIComponent(cleanQuery);
  let endpoint = '';
  
  if (storeId === 'flipkart') endpoint = `https://www.flipkart.com/search?q=${q}`;
  else if (storeId === 'amazon') endpoint = `https://www.amazon.in/s?k=${q}`;
  else if (storeId === 'croma') endpoint = `https://www.croma.com/searchB?q=${q}`;
  else if (storeId === 'tatacliq') endpoint = `https://www.tatacliq.com/search/?searchCategory=all&text=${q}`;
  else if (storeId === 'myntra') endpoint = `https://www.myntra.com/${cleanQuery.replace(/\s+/g, '-').toLowerCase()}`;
  else if (storeId === 'ajio') endpoint = `https://www.ajio.com/search/?text=${q}`;
  else if (storeId === 'reliancedigital') endpoint = `https://www.reliancedigital.in/search?q=${q}`;
  else return null;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const res = await fetch(endpoint, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (res.ok) {
      const html = await res.text();
      
      // Extract exact product detail page URL from HTML scrape result
      if (storeId === 'flipkart') {
        const m = html.match(/href="(\/[a-zA-Z0-9\-]+\/p\/itm[a-zA-Z0-9]+[^"]*)"/);
        if (m) {
          const cleanPath = m[1].split('?')[0]; // Direct product page path
          return `https://www.flipkart.com${cleanPath}`;
        }
      } else if (storeId === 'amazon') {
        const m = html.match(/href="(\/.*?\/dp\/[A-Z0-9]{10}[^"]*)"/);
        if (m) {
          const cleanPath = m[1].split('?')[0];
          return `https://www.amazon.in${cleanPath}`;
        }
      } else if (storeId === 'croma') {
        const m = html.match(/href="(\/p\/[0-9]+[^"]*)"/);
        if (m) {
          const cleanPath = m[1].split('?')[0];
          return `https://www.croma.com${cleanPath}`;
        }
      } else if (storeId === 'tatacliq') {
        const m = html.match(/href="(\/p-mp[0-9]+[^"]*)"/);
        if (m) {
          const cleanPath = m[1].split('?')[0];
          return `https://www.tatacliq.com${cleanPath}`;
        }
      } else if (storeId === 'myntra') {
        const m = html.match(/href="(\/[a-zA-Z0-9\-]+\/[0-9]+\/buy[^"]*)"/);
        if (m) {
          const cleanPath = m[1].split('?')[0];
          return `https://www.myntra.com${cleanPath}`;
        }
      }
    }
  } catch (err) {
    // Return null on failure to prevent search page fallback
  }

  return null;
}

// Runtime message listener
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'COMPARE_PRODUCT') {
    const result = NetCheapestEngine.compareProductPrices(message.product);
    sendResponse({ success: true, comparison: result });
  } else if (message.action === 'SEARCH_CATALOG') {
    const results = NetCheapestEngine.searchCatalog(message.query);
    sendResponse({ success: true, results: results });
  } else if (message.action === 'RESOLVE_DEEP_LINK') {
    resolveExactProductUrl(message.storeId, message.query).then(url => {
      sendResponse({ success: true, url: url });
    });
    return true;
  }
  return true;
});
