import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeValkey } from "./messaging-fake-valkey";

// Audience counters (src/lib/audience/counters.ts): visits, visitors and page views without any
// cookie; opted-out browsers and crawlers not counted; funnel events carry the visit's source.

vi.mock("@/lib/logging/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() } }));
vi.mock("@/lib/alert", () => ({ alert: vi.fn(async () => true) }));

const { AUDIENCE_DAY_MAX_FIELDS, AUDIENCE_KEYS, countAudienceEvent, recordHit, setAudienceValkeyForTests } = await import("@/lib/audience/counters");
const { dayFromHash } = await import("@/lib/audience/model");

const DAY = "2026-12-02";
const AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

function headers(extra: Record<string, string> = {}, ip = "196.200.1.2"): Headers {
  return new Headers({ "user-agent": AGENT, "x-forwarded-for": ip, "cf-ipcountry": "MA", ...extra });
}

let clock = new Date(`${DAY}T10:00:00Z`).getTime();
const at = (minutes: number) => new Date(new Date(`${DAY}T10:00:00Z`).getTime() + minutes * 60_000);

function setup() {
  clock = at(0).getTime();
  const queue = new FakeValkey(() => clock);
  const visits = new FakeValkey(() => clock);
  setAudienceValkeyForTests(queue.asClient() as never, visits.asClient() as never);
  const day = () => dayFromHash(DAY, Object.fromEntries(queue.hashes.get(AUDIENCE_KEYS.day(DAY)) ?? []));
  return { queue, visits, day };
}

afterEach(() => setAudienceValkeyForTests(undefined));

describe("audience counters", () => {
  it("counts a visit with its source on the first page, then page views, engaged visits and one visitor a day", async () => {
    const { day, queue } = setup();
    expect(await recordHit({ path: "/fr", referrer: "https://l.facebook.com/", search: "?utm_source=facebook&utm_medium=paid&utm_campaign=j10-test" }, headers(), at(0))).toBe(true);
    clock = at(5).getTime();
    await recordHit({ path: "/fr/annonce/velo-abc" }, headers(), at(5));
    clock = at(10).getTime();
    await recordHit({ path: "/fr/annonce/velo-abc" }, headers(), at(10));
    expect(day()).toMatchObject({ pageviews: 3, visits: 1, visitors: 1, engaged: 1 });
    expect(day().dims.src).toEqual([{ k: "facebook", n: 1 }]);
    expect(day().dims.utm).toEqual([{ k: "facebook / paid / j10-test", n: 1 }]);
    expect(day().dims.in).toEqual([{ k: "/fr", n: 1 }]);
    expect(day().dims.cc).toEqual([{ k: "MA", n: 1 }]);
    expect(day().dims.dev).toEqual([{ k: "mobile", n: 1 }]);
    expect(day().hours.pv[10]).toBe(3);
    // Nothing that names the visitor reaches the day hash.
    expect([...(queue.hashes.get(AUDIENCE_KEYS.day(DAY))?.keys() ?? [])].join(" ")).not.toMatch(/196\.200|iPhone/);
  });

  it("starts a new visit after 30 idle minutes, same visitor", async () => {
    const { day } = setup();
    await recordHit({ path: "/fr" }, headers(), at(0));
    clock = at(45).getTime();
    await recordHit({ path: "/ar" }, headers(), at(45));
    expect(day()).toMatchObject({ visits: 2, visitors: 1, pageviews: 2, engaged: 0 });
    expect(day().dims.src).toEqual([{ k: "direct", n: 2 }]);
  });

  it("does not count opted-out browsers, crawlers, probes or foreign paths", async () => {
    const { day } = setup();
    expect(await recordHit({ path: "/fr" }, headers({ "sec-gpc": "1" }), at(0))).toBe(false);
    expect(await recordHit({ path: "/fr" }, headers({ dnt: "1" }), at(0))).toBe(false);
    expect(await recordHit({ path: "/fr" }, headers({ "user-agent": "aalan-micro-probe/1" }), at(0))).toBe(false);
    expect(await recordHit({ path: "/api/x" }, headers(), at(0))).toBe(false);
    expect(day().pageviews).toBe(0);
  });

  it("counts new paths under « (autres) » once the day hash is full", async () => {
    const { day, queue } = setup();
    queue.hashes.set(AUDIENCE_KEYS.day(DAY), new Map(Array.from({ length: AUDIENCE_DAY_MAX_FIELDS }, (_, i) => [`p:/x${i}`, "1"])));
    await recordHit({ path: "/fr/new-page" }, headers(), at(0));
    const hash = queue.hashes.get(AUDIENCE_KEYS.day(DAY))!;
    expect(hash.has("p:/fr/new-page")).toBe(false);
    expect(hash.get("p:(autres)")).toBe("1");
    expect(day().pageviews).toBe(1);
  });

  it("gives funnel events the source of the current visit", async () => {
    const { day } = setup();
    await recordHit({ path: "/fr", search: "?utm_source=tiktok" }, headers(), at(0));
    await countAudienceEvent("optin", headers(), at(1));
    await countAudienceEvent("signup", headers({}, "41.1.1.1"), at(1));
    expect(day().events).toMatchObject({ optin: 1, signup: 1 });
    expect(day().eventSources.optin).toEqual([{ k: "tiktok", n: 1 }]);
    expect(day().eventSources.signup).toEqual([{ k: "direct", n: 1 }]);
  });

  it("never throws when Valkey is down", async () => {
    const { queue } = setup();
    queue.failing = true;
    expect(await recordHit({ path: "/fr" }, headers(), at(0))).toBe(false);
    await expect(countAudienceEvent("listing", headers(), at(0))).resolves.toBeUndefined();
  });
});
