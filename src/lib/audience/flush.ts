import "server-only";
import { Timestamp } from "firebase-admin/firestore";
import { COLLECTIONS } from "@/lib/db/schemas";
import { db, isFirebaseConfigured } from "@/lib/firebase/admin";
import { logger } from "@/lib/logging/logger";
import { consume, firstDegraded } from "@/lib/quota";
import { isResourceExhausted } from "@/lib/quota/gate";
import { AUDIENCE_KEYS, audienceClient, audienceDay } from "./counters";
import { dayFromHash } from "./model";

// audience-flush (nightly, 02:20 UTC; owner, 2 Dec 2026): each closed UTC day still in Valkey (up
// to a week back) becomes audienceDays/{day}, one Firestore write per day, then its hash is deleted.
// The document is set, never incremented: a run cut short and repeated writes the same numbers.
// Deferred, hash kept, while Firestore writes are degraded. The back office reads the open days
// straight from Valkey (src/lib/audience/report.ts). Days older than 25 months are deleted.

export const AUDIENCE_LOOKBACK_DAYS = 7;
/** Days kept (25 months, the cookie policy §5): each run deletes the days that just fell out. */
export const AUDIENCE_KEEP_DAYS = 761;
const DAY_MS = 24 * 3_600_000;

export interface AudienceFlushResult {
  days: string[];
  deferred: boolean;
}

export function audienceDayRef(day: string) {
  return db().collection(COLLECTIONS.audienceDays).doc(day);
}

export async function audienceFlush(now = new Date()): Promise<AudienceFlushResult> {
  const result: AudienceFlushResult = { days: [], deferred: false };
  const client = audienceClient();
  if (!client || !isFirebaseConfigured()) {
    logger.warn("audience-flush skipped: Valkey or Firebase not configured");
    return result;
  }
  for (let back = AUDIENCE_LOOKBACK_DAYS; back >= 1; back -= 1) {
    const day = audienceDay(new Date(now.getTime() - back * DAY_MS));
    const key = AUDIENCE_KEYS.day(day);
    const hash = await client.hgetall(key);
    if (Object.keys(hash).length === 0) continue;
    const degraded = await firstDegraded(["firestore.writes"]);
    if (degraded) {
      result.deferred = true;
      logger.warn({ quota: degraded, day }, "audience-flush deferred: Firestore quota degraded");
      break;
    }
    try {
      await audienceDayRef(day).set({ ...dayFromHash(day, hash), flushedAt: Timestamp.fromDate(now) });
      void consume("firestore.writes", 1);
    } catch (error) {
      if (!isResourceExhausted(error)) throw error;
      result.deferred = true;
      logger.warn({ day }, "audience-flush deferred: Firestore answered RESOURCE_EXHAUSTED");
      break;
    }
    await client.del(key);
    result.days.push(day);
  }
  if (!result.deferred) {
    try {
      const batch = db().batch();
      for (let back = 1; back <= AUDIENCE_LOOKBACK_DAYS; back += 1) batch.delete(audienceDayRef(audienceDay(new Date(now.getTime() - (AUDIENCE_KEEP_DAYS + back) * DAY_MS))));
      await batch.commit();
      void consume("firestore.writes", AUDIENCE_LOOKBACK_DAYS);
    } catch (error) {
      logger.warn({ err: (error as Error).message }, "audience-flush: old days not deleted");
    }
  }
  logger.info(result, "audience-flush done");
  return result;
}
