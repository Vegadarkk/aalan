import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Quota from "@/lib/quota";

// Audience measurement on the emulators (owner, 2 Dec 2026): the beacon route counts a page view
// without setting any cookie, audience-flush writes the closed day into audienceDays and deletes
// the Valkey hash, and the back-office report reads stored and live days and counts the funnel.

vi.mock("@/lib/quota", async (importOriginal) => ({ ...(await importOriginal<typeof Quota>()), firstDegraded: vi.fn(async () => null), headroom: vi.fn(async () => null) }));

import { POST as hitRoute } from "@/app/api/stats/hit/route";
import { AUDIENCE_KEYS, setAudienceValkeyForTests } from "@/lib/audience/counters";
import { audienceDayRef, audienceFlush } from "@/lib/audience/flush";
import { parsePeriod } from "@/lib/audience/period";
import { audienceReport, clearAudienceReportCache } from "@/lib/audience/report";
import { STATS_API } from "@/lib/contracts/endpoints";
import { resetRateLimiters } from "@/lib/rate-limit/limiter";
import { FakeValkey } from "../../unit/messaging-fake-valkey";

const ORIGIN = "http://localhost:3000";
const AGENT = "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const TODAY = new Date().toISOString().slice(0, 10);

let queue: FakeValkey;
let visits: FakeValkey;

function hit(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}${STATS_API.hit}`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", "user-agent": AGENT, "x-forwarded-for": "196.200.7.7", "cf-ipcountry": "MA", ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  resetRateLimiters();
  clearAudienceReportCache();
  queue = new FakeValkey();
  visits = new FakeValkey();
  setAudienceValkeyForTests(queue.asClient() as never, visits.asClient() as never);
});

afterAll(() => setAudienceValkeyForTests(undefined));

describe("audience", () => {
  it("counts a page view from the beacon, sets no cookie, and refuses a foreign origin", async () => {
    const response = await hitRoute(hit({ p: "/fr", r: "https://www.instagram.com/", q: "?utm_source=instagram&utm_campaign=j10-test" }) as never, { params: Promise.resolve({}) } as never);
    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toBeNull();
    const hash = queue.hashes.get(AUDIENCE_KEYS.day(TODAY));
    expect(hash?.get("pv")).toBe("1");
    expect(hash?.get("src:instagram")).toBe("1");
    expect(hash?.get("utm:instagram / - / j10-test")).toBe("1");
    const foreign = await hitRoute(hit({ p: "/fr" }, { origin: "https://evil.example" }) as never, { params: Promise.resolve({}) } as never);
    expect(foreign.status).toBe(403);
    expect(hash?.get("pv")).toBe("1");
  });

  it("writes closed days to audienceDays, then the report sums stored and live days", async () => {
    const yesterday = new Date(Date.now() - 24 * 3_600_000).toISOString().slice(0, 10);
    queue.hashes.set(AUDIENCE_KEYS.day(yesterday), new Map([["pv", "7"], ["vi", "3"], ["uv", "2"], ["en", "2"], ["src:google", "3"], ["p:/fr", "7"], ["e:signup", "1"], ["es:signup:google", "1"]]));
    queue.hashes.set(AUDIENCE_KEYS.day(TODAY), new Map([["pv", "2"], ["vi", "1"], ["uv", "1"], ["src:direct", "1"]]));
    const result = await audienceFlush();
    expect(result).toEqual({ days: [yesterday], deferred: false });
    expect(queue.hashes.has(AUDIENCE_KEYS.day(yesterday))).toBe(false);
    expect((await audienceDayRef(yesterday).get()).data()).toMatchObject({ day: yesterday, pageviews: 7, visits: 3, visitors: 2 });

    const report = await audienceReport(parsePeriod({ vue: "libre", du: yesterday, au: TODAY }));
    expect(report.current.totals).toEqual({ pageviews: 9, visits: 4, visitors: 3, engaged: 2 });
    expect(report.current.dims.src).toEqual([{ k: "google", n: 3 }, { k: "direct", n: 1 }]);
    expect(report.current.eventSources.signup).toEqual([{ k: "google", n: 1 }]);
    expect(report.series.map((point) => point.visits)).toEqual([3, 1]);
    expect(report.funnel).not.toBeNull();
  });
});
