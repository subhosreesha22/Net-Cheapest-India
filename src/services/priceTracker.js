import cron from 'node-cron';
import {
  getAllActiveWatchlists,
  logAlertNotification,
  recordWatchlistRefresh,
  upsertProductWithPrices,
} from '../db/repository.ts';
import { sendPriceDropEmail } from './alertService.js';
import { getTextEmbedding } from './mlClient.js';

let cronTask = null;
let lastTrackerRun = null;

/**
 * Runs genuine live store lookups for active watchlists, logs real price_history rows in PostgreSQL,
 * and triggers email + browser price drop alerts when lowestPrice <= targetPrice.
 */
export async function runAutomatedPriceTrackingCycle(fetchLiveStoresFn, options = {}) {
  const { userIdFilter = null, source = 'scheduled_tracker' } = options;
  const activeRows = await getAllActiveWatchlists(40);
  const targets = userIdFilter
    ? activeRows.filter((row) => row.watchlist.userId === userIdFilter)
    : activeRows;

  const summary = {
    checkedCount: 0,
    updatedCount: 0,
    alertsTriggered: 0,
    emailsSent: 0,
    triggeredItems: [],
    ranAt: new Date().toISOString(),
  };

  for (const row of targets) {
    const wl = row.watchlist;
    summary.checkedCount += 1;

    try {
      const live = await fetchLiveStoresFn(wl.title, wl.brand || '');
      const rawMatches = Array.isArray(live?.matches) ? live.matches : [];
      const matches = rawMatches.filter(
        (m) =>
          m &&
          m.priceVerified !== false &&
          m.inStock !== false &&
          Number(m.priceINR) > 0 &&
          typeof m.url === 'string' &&
          /^https:\/\//i.test(m.url)
      );
      if (matches.length === 0) continue;

      const sorted = [...matches].sort((a, b) => Number(a.priceINR) - Number(b.priceINR));
      const cheapest = sorted[0];
      const lowestPriceInr = Math.round(Number(cheapest.priceINR));
      const lowestStore = String(cheapest.storeName || wl.lowestStore || 'Indian Store');
      const productUrl = String(cheapest.url || wl.productUrl || '');

      const embResult = await getTextEmbedding(wl.title).catch(() => null);
      await upsertProductWithPrices({
        title: wl.title,
        brand: wl.brand || '',
        category: 'Tracked',
        textEmbedding: embResult?.embedding || null,
        stores: sorted.map((m) => ({
          storeId: String(m.storeId || m.storeName || '').toLowerCase().replace(/[^a-z0-9]/g, ''),
          storeName: String(m.storeName || ''),
          matchedTitle: String(m.productTitle || wl.title),
          price: Number(m.priceINR),
          url: String(m.url || ''),
          matchScore: Number(m.score || 0),
          priceVerified: true,
          inStock: true,
          verificationSource: String(m.verificationSource || 'retailer_adapter'),
        })),
        source,
      });

      const reachedTarget = lowestPriceInr > 0 && lowestPriceInr <= wl.targetPriceInr;
      let emailSent = false;

      if (reachedTarget) {
        summary.alertsTriggered += 1;
        const msg = `${wl.title} dropped to ₹${lowestPriceInr.toLocaleString('en-IN')} on ${lowestStore} (target: ₹${wl.targetPriceInr.toLocaleString('en-IN')}).`;

        if (wl.browserNotifyEnabled) {
          await logAlertNotification({
            watchlistId: wl.id,
            userId: wl.userId,
            channel: 'browser',
            triggeredPriceInr: lowestPriceInr,
            targetPriceInr: wl.targetPriceInr,
            storeName: lowestStore,
            status: 'ready',
            message: msg,
          });
        }

        const recipient = wl.notifyEmail || row.userEmail;
        if (wl.emailEnabled && recipient) {
          const emailRes = await sendPriceDropEmail({
            toEmail: recipient,
            productTitle: wl.title,
            lowestPriceInr,
            targetPriceInr: wl.targetPriceInr,
            storeName: lowestStore,
            productUrl,
          });
          emailSent = emailRes.sent;
          if (emailSent) summary.emailsSent += 1;
          await logAlertNotification({
            watchlistId: wl.id,
            userId: wl.userId,
            channel: 'email',
            triggeredPriceInr: lowestPriceInr,
            targetPriceInr: wl.targetPriceInr,
            storeName: lowestStore,
            status: emailRes.status,
            message: msg,
          });
        }

        summary.triggeredItems.push({
          watchlistId: wl.id,
          title: wl.title,
          lowestPriceInr,
          targetPriceInr: wl.targetPriceInr,
          storeName: lowestStore,
          productUrl,
          message: msg,
        });
      }

      await recordWatchlistRefresh({
        watchlistId: wl.id,
        lowestPriceInr,
        lowestStore,
        productUrl,
        alertTriggered: reachedTarget,
        alertSent: reachedTarget,
      });
      summary.updatedCount += 1;
    } catch (err) {
      console.error(
        `[PriceTracker] Failed refresh for "${wl.title}":`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  lastTrackerRun = summary;
  return summary;
}

export function startScheduledPriceTracker(fetchLiveStoresFn) {
  if (cronTask) return;
  const schedule = process.env.PRICE_TRACK_CRON || '0 */6 * * *';
  if (!cron.validate(schedule)) {
    console.warn(`[PriceTracker] Invalid cron expression "${schedule}", skipping scheduler.`);
    return;
  }

  cronTask = cron.schedule(schedule, () => {
    runAutomatedPriceTrackingCycle(fetchLiveStoresFn, { source: 'scheduled_tracker' }).catch((err) => {
      console.error('[PriceTracker] Scheduled run failed:', err instanceof Error ? err.message : String(err));
    });
  });
}

export function getLastTrackerSummary() {
  return lastTrackerRun;
}
