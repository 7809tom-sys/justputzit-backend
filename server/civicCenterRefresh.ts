/**
 * Civic-center calendars change more often than a deploy. Keep them fresh in
 * the long-running Railway service instead of depending only on an external
 * scheduler being configured.
 */

import { scrapeAllCivicCenterEventsWithHealth } from "./civicCenterScraper";
import { recordEventSourceHealth, upsertScrapedEvents } from "./db";

const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;

let running: Promise<CivicCenterRefreshResult> | null = null;

export type CivicCenterRefreshResult = {
  ok: boolean;
  scraped: number;
  inserted: number;
  sources: Awaited<ReturnType<typeof scrapeAllCivicCenterEventsWithHealth>>["outcomes"];
  timestamp: string;
};

export async function refreshCivicCenterEvents(): Promise<CivicCenterRefreshResult> {
  if (running) return running;
  running = (async () => {
    const { events, outcomes } = await scrapeAllCivicCenterEventsWithHealth();
    const inserted = await upsertScrapedEvents(events);
    await Promise.all(outcomes.map(recordEventSourceHealth));
    console.log(`[civicCenterRefresh] Scraped ${events.length} events from ${outcomes.length} civic-center sources; inserted ${inserted} new rows.`);
    return { ok: true, scraped: events.length, inserted, sources: outcomes, timestamp: new Date().toISOString() };
  })().finally(() => {
    running = null;
  });
  return running;
}

/**
 * Run once shortly after boot and then every six hours. Upserts are
 * idempotent, so restarts and overlapping scheduled scrapes are harmless.
 */
export function startCivicCenterRefreshSchedule(): void {
  if (process.env.NODE_ENV !== "production" || process.env.DISABLE_CIVIC_CENTER_REFRESH === "true") return;
  const run = () => {
    void refreshCivicCenterEvents().catch((error) => {
      console.error("[civicCenterRefresh] Refresh failed:", error);
    });
  };
  setTimeout(run, 2_000);
  setInterval(run, REFRESH_INTERVAL_MS).unref();
}
