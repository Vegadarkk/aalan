import { describe, expect, it } from "vitest";
import { MAX_PERIOD_DAYS, parsePeriod } from "@/lib/audience/period";

// Periods of the audience report (src/lib/audience/period.ts): UTC days, ISO weeks.

const NOW = new Date("2026-12-02T15:00:00Z"); // a Wednesday

describe("audience periods", () => {
  it("defaults to today, by the hour, with no next day", () => {
    const period = parsePeriod({}, NOW);
    expect(period).toMatchObject({ unit: "jour", from: "2026-12-02", to: "2026-12-02", days: 1, bucket: "hour", nextQuery: null, prevQuery: "vue=jour&date=2026-12-01" });
    expect(period.previous).toEqual({ from: "2026-12-01", to: "2026-12-01" });
  });

  it("takes the ISO week, Monday to Sunday", () => {
    const period = parsePeriod({ vue: "semaine", date: "2026-12-02" }, NOW);
    expect(period).toMatchObject({ from: "2026-11-30", to: "2026-12-06", days: 7, bucket: "day", nextQuery: null });
    expect(period.previous).toEqual({ from: "2026-11-23", to: "2026-11-29" });
  });

  it("takes a calendar month and a year", () => {
    expect(parsePeriod({ vue: "mois", date: "2026-11-15" }, NOW)).toMatchObject({ from: "2026-11-01", to: "2026-11-30", days: 30, nextQuery: "vue=mois&date=2026-12-01", label: "novembre 2026" });
    expect(parsePeriod({ vue: "annee", date: "2026-03-01" }, NOW)).toMatchObject({ from: "2026-01-01", to: "2026-12-31", days: 365, bucket: "month", nextQuery: null });
  });

  it("takes free dates, swapped, capped to today and to the longest period", () => {
    expect(parsePeriod({ vue: "libre", du: "2026-12-10", au: "2026-11-20" }, NOW)).toMatchObject({ from: "2026-11-20", to: "2026-12-02", days: 13 });
    expect(parsePeriod({ vue: "libre", du: "2020-01-01", au: "2026-12-01" }, NOW).days).toBe(MAX_PERIOD_DAYS);
  });

  it("ignores invalid input", () => {
    expect(parsePeriod({ vue: "x", date: "2026-02-31" }, NOW)).toMatchObject({ unit: "jour", from: "2026-12-02" });
    expect(parsePeriod({ vue: "jour", date: "2027-05-01" }, NOW).from).toBe("2026-12-02");
  });
});
