import "server-only";
import { Timestamp, type Query } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/db/schemas";
import { db, isFirebaseConfigured } from "@/lib/firebase/admin";
import { logger } from "@/lib/logging/logger";
import { aggregationReads, consume } from "@/lib/quota";
import { AUDIENCE_KEYS, audienceClient } from "./counters";
import { AUDIENCE_LOOKBACK_DAYS, audienceDayRef } from "./flush";
import { dayFromHash, normalizeDay, sumDays, type AudienceDay, type AudienceSums, type AudienceTotals } from "./model";
import { addDays, bucketKey, bucketLabel, daysOf, isoDay, parseDay, type Period } from "./period";

// The audience report of the back office (owner, 2 Dec 2026): the days of a period, from Valkey for
// the days not flushed yet (today, and any day a deferred flush kept) and from audienceDays/{day}
// for the others, summed, with the period just before for comparison and the funnel counted in
// Firestore (count aggregations, one read per 1 000 entries: true for any period, before the
// measurement started too). Kept one minute per period in the process.

const CACHE_MS = 60_000;
const READ_CHUNK = 100;

export interface SeriesPoint {
  key: string;
  label: string;
  visits: number;
  pageviews: number;
  visitors: number;
}

/** Firestore counts of the period: what happened, whatever the measurement saw. */
export interface FunnelCounts {
  /** Confirmed addresses of the opening list (newsletter.confirmedAt). */
  optinConfirmed: number;
  /** Member accounts created (users.createdAt; pending ones are purged after 24 h). */
  accounts: number;
  /** Pro applications sent (proProfiles.kybc.submittedAt). */
  proApplications: number;
  /** Listings created (listings.createdAt; drafts included). */
  listings: number;
}

export interface AudienceReport {
  period: Period;
  current: AudienceSums;
  previous: AudienceTotals;
  series: SeriesPoint[];
  funnel: FunnelCounts | null;
  previousFunnel: FunnelCounts | null;
  /** Days of the period with no measurement at all (before it started, or Valkey and Firestore down). */
  emptyDays: number;
  generatedAt: string;
}

const cache = new Map<string, { at: number; report: AudienceReport }>();

/** Tests: forget the cached reports. */
export function clearAudienceReportCache(): void {
  cache.clear();
}

async function readDays(from: string, to: string, now: Date): Promise<AudienceDay[]> {
  const today = isoDay(now);
  const list = daysOf(from, to > today ? today : to);
  if (list.length === 0) return [];
  const found = new Map<string, AudienceDay>();
  const client = audienceClient();
  const liveFrom = addDays(today, -(AUDIENCE_LOOKBACK_DAYS + 1));
  if (client) {
    for (const day of list.filter((value) => value >= liveFrom)) {
      try {
        const hash = await client.hgetall(AUDIENCE_KEYS.day(day));
        if (Object.keys(hash).length > 0) found.set(day, dayFromHash(day, hash));
      } catch (error) {
        logger.warn({ err: (error as Error).message, day }, "audience report: Valkey unavailable");
      }
    }
  }
  const stored = list.filter((day) => !found.has(day) && day < today);
  if (stored.length > 0 && isFirebaseConfigured()) {
    for (let start = 0; start < stored.length; start += READ_CHUNK) {
      const snapshots = await db().getAll(...stored.slice(start, start + READ_CHUNK).map((day) => audienceDayRef(day)));
      void consume("firestore.reads", Math.max(1, snapshots.length));
      for (const snapshot of snapshots) if (snapshot.exists) found.set(snapshot.id, normalizeDay(snapshot.id, snapshot.data() as Partial<AudienceDay>));
    }
  }
  return list.map((day) => found.get(day) ?? normalizeDay(day, undefined));
}

async function count(query: Query): Promise<number> {
  const snapshot = await query.count().get();
  const value = snapshot.data().count;
  void consume("firestore.reads", aggregationReads(value));
  return value;
}

async function funnelCounts(from: string, to: string): Promise<FunnelCounts | null> {
  if (!isFirebaseConfigured()) return null;
  const start = Timestamp.fromDate(parseDay(from));
  const end = Timestamp.fromDate(parseDay(addDays(to, 1)));
  const between = (collection: string, field: string) => db().collection(collection).where(field, ">=", start).where(field, "<", end);
  try {
    const [optinConfirmed, accounts, proApplications, listings] = await Promise.all([
      count(between(COLLECTIONS.newsletter, "confirmedAt")),
      count(between(COLLECTIONS.users, "createdAt")),
      count(between(COLLECTIONS.proProfiles, "kybc.submittedAt")),
      count(between(COLLECTIONS.listings, "createdAt")),
    ]);
    return { optinConfirmed, accounts, proApplications, listings };
  } catch (error) {
    logger.warn({ err: (error as Error).message }, "audience report: funnel counts unavailable");
    return null;
  }
}

function series(period: Period, days: readonly AudienceDay[]): SeriesPoint[] {
  if (period.bucket === "hour") {
    const day = days[0];
    return Array.from({ length: 24 }, (_, hour) => {
      const key = String(hour).padStart(2, "0");
      return { key, label: bucketLabel("hour", key), visits: day?.hours.vi[hour] ?? 0, pageviews: day?.hours.pv[hour] ?? 0, visitors: 0 };
    });
  }
  const points = new Map<string, SeriesPoint>();
  for (const day of daysOf(period.from, period.to)) {
    const key = bucketKey(period.bucket, day);
    if (!points.has(key)) points.set(key, { key, label: bucketLabel(period.bucket, key), visits: 0, pageviews: 0, visitors: 0 });
  }
  for (const day of days) {
    const point = points.get(bucketKey(period.bucket, day.day));
    if (!point) continue;
    point.visits += day.visits;
    point.pageviews += day.pageviews;
    point.visitors += day.visitors;
  }
  return [...points.values()];
}

export async function audienceReport(period: Period, now = new Date()): Promise<AudienceReport> {
  const cacheKey = `${period.from}|${period.to}`;
  const hit = cache.get(cacheKey);
  if (hit && now.getTime() - hit.at < CACHE_MS) return hit.report;
  const [days, previousDays, funnel, previousFunnel] = await Promise.all([
    readDays(period.from, period.to, now),
    readDays(period.previous.from, period.previous.to, now),
    funnelCounts(period.from, period.to),
    funnelCounts(period.previous.from, period.previous.to),
  ]);
  const report: AudienceReport = {
    period,
    current: sumDays(days),
    previous: sumDays(previousDays, 0).totals,
    series: series(period, days),
    funnel,
    previousFunnel,
    emptyDays: days.filter((day) => day.pageviews === 0 && day.visits === 0).length,
    generatedAt: now.toISOString(),
  };
  if (cache.size > 50) cache.clear();
  cache.set(cacheKey, { at: now.getTime(), report });
  return report;
}
