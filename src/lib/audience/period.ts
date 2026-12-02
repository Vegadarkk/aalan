// Periods of the audience report (back office, owner 2 Dec 2026): a day, an ISO week (Monday to
// Sunday), a calendar month, a year, or free dates, all in UTC days (Morocco is on UTC). Pure.

export const PERIOD_UNITS = ["jour", "semaine", "mois", "annee", "libre"] as const;
export type PeriodUnit = (typeof PERIOD_UNITS)[number];
export type Bucket = "hour" | "day" | "week" | "month";

/** Longest period read at once (a year and a bit): ~400 documents. */
export const MAX_PERIOD_DAYS = 400;
const DAY_MS = 24 * 3_600_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface Period {
  unit: PeriodUnit;
  /** First and last day, inclusive (YYYY-MM-DD). */
  from: string;
  to: string;
  days: number;
  label: string;
  bucket: Bucket;
  /** The period just before, of the same length (comparison). */
  previous: { from: string; to: string };
  /** Query strings of the previous and next period of the same unit (null: next would be in the future). */
  prevQuery: string;
  nextQuery: string | null;
}

export const isoDay = (at: Date) => at.toISOString().slice(0, 10);
export const parseDay = (day: string) => new Date(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number) => isoDay(new Date(parseDay(day).getTime() + n * DAY_MS));
export const dayCount = (from: string, to: string) => Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / DAY_MS) + 1;

function validDay(value: string | undefined | null): string | null {
  if (!value || !ISO_DAY.test(value)) return null;
  const at = parseDay(value);
  return Number.isNaN(at.getTime()) || isoDay(at) !== value ? null : value;
}

/** Every day from `from` to `to`, inclusive. */
export function daysOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let day = from; day <= to && out.length <= MAX_PERIOD_DAYS; day = addDays(day, 1)) out.push(day);
  return out;
}

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", ...options });
const longDay = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const shortDay = fmt({ day: "numeric", month: "short" });
const shortDayYear = fmt({ day: "numeric", month: "short", year: "numeric" });
const monthYear = fmt({ month: "long", year: "numeric" });

function rangeLabel(from: string, to: string): string {
  if (from === to) return longDay.format(parseDay(from));
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `Du ${(sameYear ? shortDay : shortDayYear).format(parseDay(from))} au ${shortDayYear.format(parseDay(to))}`;
}

function bounds(unit: Exclude<PeriodUnit, "libre">, anchor: string): { from: string; to: string } {
  const at = parseDay(anchor);
  if (unit === "jour") return { from: anchor, to: anchor };
  if (unit === "semaine") {
    const from = addDays(anchor, -((at.getUTCDay() + 6) % 7));
    return { from, to: addDays(from, 6) };
  }
  if (unit === "mois") {
    const from = `${anchor.slice(0, 7)}-01`;
    return { from, to: isoDay(new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0))) };
  }
  return { from: `${anchor.slice(0, 4)}-01-01`, to: `${anchor.slice(0, 4)}-12-31` };
}

function shift(unit: Exclude<PeriodUnit, "libre">, anchor: string, step: 1 | -1): string {
  const at = parseDay(anchor);
  if (unit === "jour") return addDays(anchor, step);
  if (unit === "semaine") return addDays(anchor, 7 * step);
  if (unit === "mois") return isoDay(new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + step, 1)));
  return `${at.getUTCFullYear() + step}-01-01`;
}

function bucketFor(days: number): Bucket {
  if (days === 1) return "hour";
  if (days <= 92) return "day";
  if (days <= 200) return "week";
  return "month";
}

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** The period asked by the page's query (`vue`, `date`, `du`, `au`); today by default. */
export function parsePeriod(params: Params, now = new Date()): Period {
  const today = isoDay(now);
  const raw = one(params.vue);
  const unit: PeriodUnit = (PERIOD_UNITS as readonly string[]).includes(raw ?? "") ? (raw as PeriodUnit) : "jour";
  let from: string;
  let to: string;
  let label: string;
  let prevQuery: string;
  let nextQuery: string | null;
  if (unit === "libre") {
    let start = validDay(one(params.du)) ?? addDays(today, -29);
    let end = validDay(one(params.au)) ?? today;
    if (start > end) [start, end] = [end, start];
    if (end > today) end = today;
    if (start > end) start = end;
    if (dayCount(start, end) > MAX_PERIOD_DAYS) start = addDays(end, -(MAX_PERIOD_DAYS - 1));
    from = start;
    to = end;
    label = rangeLabel(from, to);
    const length = dayCount(from, to);
    prevQuery = `vue=libre&du=${addDays(from, -length)}&au=${addDays(from, -1)}`;
    const nextFrom = addDays(to, 1);
    nextQuery = nextFrom > today ? null : `vue=libre&du=${nextFrom}&au=${addDays(to, length) > today ? today : addDays(to, length)}`;
  } else {
    let anchor = validDay(one(params.date)) ?? today;
    if (anchor > today) anchor = today;
    ({ from, to } = bounds(unit, anchor));
    label =
      unit === "jour"
        ? longDay.format(parseDay(from))
        : unit === "semaine"
          ? `Semaine ${rangeLabel(from, to).replace(/^Du/, "du")}`
          : unit === "mois"
            ? monthYear.format(parseDay(from))
            : `Année ${from.slice(0, 4)}`;
    const previousAnchor = shift(unit, anchor, -1);
    const nextAnchor = shift(unit, anchor, 1);
    prevQuery = `vue=${unit}&date=${previousAnchor}`;
    nextQuery = bounds(unit, nextAnchor).from > today ? null : `vue=${unit}&date=${nextAnchor > today ? today : nextAnchor}`;
  }
  const days = dayCount(from, to);
  return { unit, from, to, days, label, bucket: bucketFor(days), previous: { from: addDays(from, -days), to: addDays(from, -1) }, prevQuery, nextQuery };
}

/** The label of a chart bucket starting on `day` (or at `hour`). */
export function bucketKey(bucket: Bucket, day: string): string {
  if (bucket === "week") return addDays(day, -((parseDay(day).getUTCDay() + 6) % 7));
  if (bucket === "month") return `${day.slice(0, 7)}-01`;
  return day;
}

export function bucketLabel(bucket: Bucket, key: string): string {
  if (bucket === "hour") return `${key} h`;
  if (bucket === "month") return fmt({ month: "short", year: "2-digit" }).format(parseDay(key));
  if (bucket === "week") return `sem. ${shortDay.format(parseDay(key))}`;
  return shortDay.format(parseDay(key));
}
