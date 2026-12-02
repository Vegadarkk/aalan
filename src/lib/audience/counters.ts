import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { Redis } from "ioredis";
import { alert } from "@/lib/alert";
import { serverEnv } from "@/lib/env";
import { logger } from "@/lib/logging/logger";
import { requestIdentity } from "@/lib/rate-limit/keys";
import { isValkeyConfigured, valkey } from "@/lib/valkey/clients";
import { agentInfo, attribute, countryOf, CRAWLER, DIRECT, normalizePath, OTHER } from "./classify";
import type { AudienceEvent } from "./model";

// Audience measurement of the site (owner, 2 Dec 2026), first party and without any cookie or
// browser storage: the page-view beacon (POST /api/stats/hit) and the funnel events of the server
// add to one Valkey hash per UTC day, written once a night into audienceDays/{day}
// (src/lib/audience/flush.ts). Never a Firestore write per page view.
//
// A visitor is sha256(salt of the day | IP bucket | user agent), cut to 16 characters: the salt is
// random, drawn each UTC day and dropped after two, so the hash cannot be recomputed later nor
// followed from one day to the next (the CNIL's conditions for a consent-free audience measure).
// The IP and the user agent are never stored. A browser sending Global Privacy Control or Do Not
// Track is not counted at all (the cookie policy, §5, says so).
//
// Keys:
//   valkey-queue (persistent until the flush): aud:day:{day} (hash, fields below), aud:salt:{day}
//   valkey-ratelimit (evicts; request-keyed): aud:v:{visitor} (the visit's source, 30 minutes
//     idle), aud:n:{visitor} (its page views), aud:u:{day}:{visitor} (seen today)
// Fields of aud:day:{day}: pv, vi, uv, en (visits of 2+ pages), h:{HH} / hv:{HH} (page views and
// visits per UTC hour), p:{path} (page views), and per visit in:{entry path}, src:{source},
// ref:{host}, utm:{source / medium / campaign}, cc:{country}, dev:, br:, os:; e:{event} and
// es:{event}:{source}. Past AUDIENCE_DAY_MAX_FIELDS fields, new paths, hosts, campaigns and sources
// are counted under "(autres)" (forged paths cannot grow the hash without bound).

export const AUDIENCE_KEYS = {
  day: (day: string) => `aud:day:${day}`,
  salt: (day: string) => `aud:salt:${day}`,
  visit: (visitor: string) => `aud:v:${visitor}`,
  views: (visitor: string) => `aud:n:${visitor}`,
  seen: (day: string, visitor: string) => `aud:u:${day}:${visitor}`,
} as const;

export const AUDIENCE_DAY_TTL_MS = 9 * 24 * 3_600_000;
const SALT_TTL_SECONDS = 2 * 24 * 3_600;
export const VISIT_IDLE_SECONDS = 30 * 60;
const SEEN_TTL_SECONDS = 26 * 3_600;
export const AUDIENCE_DAY_MAX_FIELDS = 20_000;
const VALKEY_TIMEOUT_MS = 500;
const HIGH_CARDINALITY = new Set(["p", "in", "ref", "utm", "src", "es"]);

export type AudienceValkey = Pick<Redis, "multi" | "set" | "get" | "hgetall" | "hlen" | "del">;
export type VisitValkey = Pick<Redis, "multi" | "get">;

let queueForTests: AudienceValkey | null | undefined;
let visitsForTests: VisitValkey | null | undefined;
const salts = new Map<string, string>();

/** Tests: fake clients (null = unconfigured); undefined restores the real ones and clears the salt cache. */
export function setAudienceValkeyForTests(queue: AudienceValkey | null | undefined, visits?: VisitValkey | null): void {
  queueForTests = queue;
  visitsForTests = visits === undefined ? (queue as VisitValkey | null | undefined) : visits;
  salts.clear();
}

/** The day hashes and salts: valkey-queue. */
export function audienceClient(): AudienceValkey | null {
  if (queueForTests !== undefined) return queueForTests;
  return isValkeyConfigured("queue") ? valkey("queue") : null;
}

function visitClient(): VisitValkey | null {
  if (visitsForTests !== undefined) return visitsForTests;
  return isValkeyConfigured("ratelimit") ? valkey("ratelimit") : null;
}

/** The UTC day of `at`, YYYY-MM-DD. */
export function audienceDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

function timed<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("valkey timeout")), VALKEY_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** The day's random salt, drawn by the first request of the day (shared by every process through Valkey). */
async function daySalt(client: AudienceValkey, day: string): Promise<string | null> {
  const cached = salts.get(day);
  if (cached) return cached;
  const key = AUDIENCE_KEYS.salt(day);
  await timed(client.set(key, randomBytes(18).toString("base64url"), "EX", SALT_TTL_SECONDS, "NX"));
  const salt = await timed(client.get(key));
  if (!salt) return null;
  if (salts.size > 4) salts.clear();
  salts.set(day, salt);
  return salt;
}

function visitorOf(salt: string, headers: Headers): string {
  const agent = headers.get("user-agent") ?? "";
  return createHash("sha256").update(`${salt}|${requestIdentity(headers).ipBucket}|${agent}`).digest("base64url").slice(0, 16);
}

/** The browser asked not to be tracked (Global Privacy Control, Do Not Track), or is a crawler. */
export function optedOut(headers: Headers): boolean {
  const agent = headers.get("user-agent") ?? "";
  return headers.get("sec-gpc") === "1" || headers.get("dnt") === "1" || agent === "" || CRAWLER.test(agent);
}

/** The site's own hosts: their referrers are internal. */
export function siteHosts(): string[] {
  try {
    return [new URL(serverEnv().SITE_URL).hostname.replace(/^www\./, "")];
  } catch {
    return [];
  }
}

async function bump(client: AudienceValkey, day: string, fields: string[]): Promise<void> {
  const key = AUDIENCE_KEYS.day(day);
  let names = fields;
  if ((await timed(client.hlen(key))) >= AUDIENCE_DAY_MAX_FIELDS) {
    if (Math.random() < 0.01) {
      void alert({
        severity: "P2",
        title: "Mesure d'audience : plafond du jour atteint",
        body: `${key} a atteint ${AUDIENCE_DAY_MAX_FIELDS} champs : les nouvelles pages, sources et campagnes du jour sont comptées sous « ${OTHER} ». Les totaux restent justes.`,
      });
    }
    names = fields.map((field) => {
      const colon = field.indexOf(":");
      const prefix = field.slice(0, colon);
      if (colon === -1 || !HIGH_CARDINALITY.has(prefix)) return field;
      if (prefix === "es") return `es:${field.slice(colon + 1).split(":", 1)[0]}:${OTHER}`;
      return `${prefix}:${OTHER}`;
    });
  }
  let chain = client.multi();
  for (const field of names) chain = chain.hincrby(key, field, 1);
  await timed(chain.pexpire(key, AUDIENCE_DAY_TTL_MS).exec());
}

export interface HitInput {
  /** location.pathname of the page shown. */
  path: string;
  /** document.referrer, on the first page of a page load only. */
  referrer?: string | undefined;
  /** location.search of the first page of a page load (UTM, ad click ids). */
  search?: string | undefined;
}

/** One page view. Best effort: never throws, never slows the answer beyond Valkey's timeout. */
export async function recordHit(input: HitInput, headers: Headers, now = new Date()): Promise<boolean> {
  const client = audienceClient();
  const visits = visitClient();
  const path = normalizePath(input.path);
  if (!client || !visits || !path || optedOut(headers)) return false;
  const day = audienceDay(now);
  const hour = String(now.getUTCHours()).padStart(2, "0");
  try {
    const salt = await daySalt(client, day);
    if (!salt) return false;
    const visitor = visitorOf(salt, headers);
    const origin = attribute(input.search, input.referrer, siteHosts());
    const visitKey = AUDIENCE_KEYS.visit(visitor);
    const viewsKey = AUDIENCE_KEYS.views(visitor);
    const result = await timed(
      visits
        .multi()
        .set(visitKey, origin.source, "EX", VISIT_IDLE_SECONDS, "NX")
        .get(visitKey)
        .pexpire(visitKey, VISIT_IDLE_SECONDS * 1000)
        .incr(viewsKey)
        .pexpire(viewsKey, VISIT_IDLE_SECONDS * 1000)
        .set(AUDIENCE_KEYS.seen(day, visitor), "1", "EX", SEEN_TTL_SECONDS, "NX")
        .exec(),
    );
    const views = Number(result?.[3]?.[1] ?? 0);
    const firstToday = result?.[5]?.[1] === "OK";
    const fields = ["pv", `h:${hour}`, `p:${path}`];
    if (views <= 1) {
      const agent = agentInfo(headers.get("user-agent") ?? "");
      fields.push("vi", `hv:${hour}`, `in:${path}`, `src:${origin.source}`, `cc:${countryOf(headers.get("cf-ipcountry"))}`, `dev:${agent.device}`, `br:${agent.browser}`, `os:${agent.os}`);
      if (origin.referrer) fields.push(`ref:${origin.referrer}`);
      if (origin.campaign) fields.push(`utm:${origin.campaign}`);
    }
    if (views === 2) fields.push("en");
    if (firstToday) fields.push("uv");
    await bump(client, day, fields);
    return true;
  } catch (error) {
    logger.warn({ err: (error as Error).message }, "audience counter unavailable");
    return false;
  }
}

/**
 * A funnel event (opening-list sign-up, account, Pro application, listing), counted with the
 * source of the visit it happened in ("direct" when none is known). Never throws.
 */
export async function countAudienceEvent(event: AudienceEvent, headers: Headers, now = new Date()): Promise<void> {
  const client = audienceClient();
  if (!client) return;
  const day = audienceDay(now);
  try {
    let source = DIRECT;
    const visits = visitClient();
    if (visits && !optedOut(headers)) {
      const salt = await daySalt(client, day);
      if (salt) source = (await timed(visits.get(AUDIENCE_KEYS.visit(visitorOf(salt, headers))))) ?? DIRECT;
    }
    await bump(client, day, [`e:${event}`, `es:${event}:${source}`]);
  } catch (error) {
    logger.warn({ err: (error as Error).message }, "audience counter unavailable");
  }
}
