import { OTHER } from "./classify";

// Audience measurement (owner, 2 Dec 2026): the shape of one UTC day, built from its Valkey hash
// (src/lib/audience/counters.ts) and stored as audienceDays/{YYYY-MM-DD} by the nightly flush, and
// the sums of a period that the back office shows. Pure: shared by the flush, the report and tests.
// Visitor-provided strings (paths, hosts, campaigns) are only ever values here ({ k, n } rows),
// never a Firestore field name.

/** Server-side events of the funnel, counted with the visit's source. */
export const AUDIENCE_EVENTS = ["optin", "optin_ok", "signup", "pro_apply", "listing"] as const;
export type AudienceEvent = (typeof AUDIENCE_EVENTS)[number];

/** Breakdowns of the visits (`src` … `os`, `in` = entry page) and of the page views (`p`). */
export const AUDIENCE_DIMS = ["src", "ref", "utm", "cc", "dev", "br", "os", "in", "p"] as const;
export type AudienceDim = (typeof AUDIENCE_DIMS)[number];

/** Rows a stored day keeps per breakdown; the rest is summed into "(autres)". */
export const DIM_KEEP: Record<AudienceDim, number> = { src: 100, ref: 100, utm: 100, cc: 100, dev: 10, br: 30, os: 20, in: 200, p: 300 };
const EVENT_SOURCES_KEEP = 50;

export interface CountRow {
  k: string;
  n: number;
}

export interface AudienceDay {
  day: string;
  pageviews: number;
  /** A visit: page views of one visitor with less than 30 minutes between them. */
  visits: number;
  /** Distinct visitors of the day (a daily salted hash: never followed from one day to the next). */
  visitors: number;
  /** Visits of two pages or more (the others are bounces). */
  engaged: number;
  /** Page views and visits per UTC hour (24 entries). */
  hours: { pv: number[]; vi: number[] };
  dims: Record<AudienceDim, CountRow[]>;
  events: Record<AudienceEvent, number>;
  /** Each event by the source of the visit it happened in. */
  eventSources: Record<AudienceEvent, CountRow[]>;
}

const zeros = () => Array.from({ length: 24 }, () => 0);

export function emptyDay(day: string): AudienceDay {
  return {
    day,
    pageviews: 0,
    visits: 0,
    visitors: 0,
    engaged: 0,
    hours: { pv: zeros(), vi: zeros() },
    dims: Object.fromEntries(AUDIENCE_DIMS.map((dim) => [dim, []])) as unknown as Record<AudienceDim, CountRow[]>,
    events: Object.fromEntries(AUDIENCE_EVENTS.map((event) => [event, 0])) as Record<AudienceEvent, number>,
    eventSources: Object.fromEntries(AUDIENCE_EVENTS.map((event) => [event, []])) as unknown as Record<AudienceEvent, CountRow[]>,
  };
}

const DIM_SET: ReadonlySet<string> = new Set(AUDIENCE_DIMS);
const EVENT_SET: ReadonlySet<string> = new Set(AUDIENCE_EVENTS);

/** Rows sorted by count (then key), the first `keep` kept and the rest summed into "(autres)". */
export function topRows(counts: Map<string, number>, keep: number): CountRow[] {
  const rows = [...counts].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const kept = rows.slice(0, keep).map(([k, n]) => ({ k, n }));
  const rest = rows.slice(keep).reduce((sum, [, n]) => sum + n, 0);
  if (rest > 0) {
    const other = kept.find((row) => row.k === OTHER);
    if (other) other.n += rest;
    else kept.push({ k: OTHER, n: rest });
  }
  return kept;
}

function add(map: Map<string, number>, key: string, n: number): void {
  map.set(key, (map.get(key) ?? 0) + n);
}

/** A day from its Valkey hash (fields of counters.ts); unknown fields are ignored. */
export function dayFromHash(day: string, hash: Record<string, string>): AudienceDay {
  const out = emptyDay(day);
  const dims = new Map(AUDIENCE_DIMS.map((dim) => [dim, new Map<string, number>()]));
  const sources = new Map(AUDIENCE_EVENTS.map((event) => [event, new Map<string, number>()]));
  for (const [field, raw] of Object.entries(hash)) {
    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (field === "pv") out.pageviews = n;
    else if (field === "vi") out.visits = n;
    else if (field === "uv") out.visitors = n;
    else if (field === "en") out.engaged = n;
    else {
      const colon = field.indexOf(":");
      if (colon === -1) continue;
      const prefix = field.slice(0, colon);
      const rest = field.slice(colon + 1);
      if (prefix === "h" || prefix === "hv") {
        const hour = Number.parseInt(rest, 10);
        if (hour >= 0 && hour < 24) (prefix === "h" ? out.hours.pv : out.hours.vi)[hour] = n;
      } else if (prefix === "e") {
        if (EVENT_SET.has(rest)) out.events[rest as AudienceEvent] = n;
      } else if (prefix === "es") {
        const split = rest.indexOf(":");
        const event = rest.slice(0, split);
        if (split > 0 && EVENT_SET.has(event)) add(sources.get(event as AudienceEvent)!, rest.slice(split + 1), n);
      } else if (DIM_SET.has(prefix)) add(dims.get(prefix as AudienceDim)!, rest, n);
    }
  }
  for (const dim of AUDIENCE_DIMS) out.dims[dim] = topRows(dims.get(dim)!, DIM_KEEP[dim]);
  for (const event of AUDIENCE_EVENTS) out.eventSources[event] = topRows(sources.get(event)!, EVENT_SOURCES_KEEP);
  return out;
}

/** A stored day read back: missing parts (older shapes, partial documents) read as zero. */
export function normalizeDay(day: string, raw: Partial<AudienceDay> | undefined): AudienceDay {
  const out = emptyDay(day);
  if (!raw) return out;
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);
  const rows = (value: unknown): CountRow[] => (Array.isArray(value) ? value.filter((row): row is CountRow => typeof row?.k === "string" && typeof row?.n === "number").map((row) => ({ k: row.k, n: num(row.n) })) : []);
  out.pageviews = num(raw.pageviews);
  out.visits = num(raw.visits);
  out.visitors = num(raw.visitors);
  out.engaged = num(raw.engaged);
  for (const key of ["pv", "vi"] as const) {
    const values = raw.hours?.[key];
    if (Array.isArray(values)) for (let hour = 0; hour < 24; hour += 1) out.hours[key][hour] = num(values[hour]);
  }
  for (const dim of AUDIENCE_DIMS) out.dims[dim] = rows(raw.dims?.[dim]);
  for (const event of AUDIENCE_EVENTS) {
    out.events[event] = num(raw.events?.[event]);
    out.eventSources[event] = rows(raw.eventSources?.[event]);
  }
  return out;
}

export interface AudienceTotals {
  pageviews: number;
  visits: number;
  /** Sum of the daily distinct visitors (one person on two days counts twice). */
  visitors: number;
  engaged: number;
}

export interface AudienceSums {
  totals: AudienceTotals;
  hours: { pv: number[]; vi: number[] };
  dims: Record<AudienceDim, CountRow[]>;
  events: Record<AudienceEvent, number>;
  eventSources: Record<AudienceEvent, CountRow[]>;
}

/** The sums of several days; `keep` rows per breakdown in the result. */
export function sumDays(days: readonly AudienceDay[], keep = 50): AudienceSums {
  const totals: AudienceTotals = { pageviews: 0, visits: 0, visitors: 0, engaged: 0 };
  const hours = { pv: zeros(), vi: zeros() };
  const dims = new Map(AUDIENCE_DIMS.map((dim) => [dim, new Map<string, number>()]));
  const events = Object.fromEntries(AUDIENCE_EVENTS.map((event) => [event, 0])) as Record<AudienceEvent, number>;
  const sources = new Map(AUDIENCE_EVENTS.map((event) => [event, new Map<string, number>()]));
  for (const day of days) {
    totals.pageviews += day.pageviews;
    totals.visits += day.visits;
    totals.visitors += day.visitors;
    totals.engaged += day.engaged;
    for (let hour = 0; hour < 24; hour += 1) {
      hours.pv[hour]! += day.hours.pv[hour] ?? 0;
      hours.vi[hour]! += day.hours.vi[hour] ?? 0;
    }
    for (const dim of AUDIENCE_DIMS) for (const row of day.dims[dim]) add(dims.get(dim)!, row.k, row.n);
    for (const event of AUDIENCE_EVENTS) {
      events[event] += day.events[event];
      for (const row of day.eventSources[event]) add(sources.get(event)!, row.k, row.n);
    }
  }
  return {
    totals,
    hours,
    dims: Object.fromEntries(AUDIENCE_DIMS.map((dim) => [dim, topRows(dims.get(dim)!, keep)])) as unknown as Record<AudienceDim, CountRow[]>,
    events,
    eventSources: Object.fromEntries(AUDIENCE_EVENTS.map((event) => [event, topRows(sources.get(event)!, keep)])) as unknown as Record<AudienceEvent, CountRow[]>,
  };
}
