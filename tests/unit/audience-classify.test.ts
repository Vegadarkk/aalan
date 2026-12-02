import { describe, expect, it } from "vitest";
import { agentInfo, attribute, cleanLabel, countryOf, CRAWLER, normalizePath, OTHER } from "@/lib/audience/classify";
import { dayFromHash, normalizeDay, sumDays, topRows } from "@/lib/audience/model";

// Audience measurement (src/lib/audience): what a page view is reduced to, and the day model.

const SITE = ["aalan.ma"];
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID_FB = "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 [FBAN/EMA;FBLC/fr_FR;FBAV/440.0]";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

describe("audience classification", () => {
  it("keeps site paths only, without query, trailing slash, API or back office", () => {
    expect(normalizePath("/fr/annonce/velo-123?utm_source=x#top")).toBe("/fr/annonce/velo-123");
    expect(normalizePath("/fr/")).toBe("/fr");
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("/api/stats/hit")).toBeNull();
    expect(normalizePath("/admin")).toBeNull();
    expect(normalizePath("//evil.example")).toBeNull();
    expect(normalizePath("https://evil.example/x")).toBeNull();
    expect(normalizePath("/fr/<script>")).toBeNull();
    expect(normalizePath(`/${"a".repeat(300)}`)?.length).toBe(121);
  });

  it("names the source: UTM first, then ad click ids, then the referrer, else direct", () => {
    expect(attribute("?utm_source=Facebook&utm_medium=paid&utm_campaign=J10 Test", "https://l.facebook.com/", SITE)).toEqual({ source: "facebook", referrer: "l.facebook.com", campaign: "facebook / paid / j10-test" });
    expect(attribute("?fbclid=abc", null, SITE).source).toBe("facebook");
    expect(attribute("?gclid=abc", null, SITE).source).toBe("google-ads");
    expect(attribute("", "https://www.google.co.ma/", SITE)).toEqual({ source: "google", referrer: "google.co.ma", campaign: null });
    expect(attribute("", "https://lm.facebook.com/l.php", SITE).source).toBe("facebook");
    expect(attribute("", "https://blog.example.org/post", SITE)).toEqual({ source: "blog.example.org", referrer: "blog.example.org", campaign: null });
    expect(attribute("", "https://aalan.ma/fr", SITE)).toEqual({ source: "direct", referrer: null, campaign: null });
    expect(attribute(null, "javascript:alert(1)", SITE).source).toBe("direct");
  });

  it("reduces labels to short lowercase words", () => {
    expect(cleanLabel(" Été  2026 / Promo! ")).toBe("ete-2026-promo");
    expect(cleanLabel("")).toBeNull();
    expect(cleanLabel("x".repeat(200))?.length).toBe(60);
  });

  it("reads device, browser and system families, in-app browsers included", () => {
    expect(agentInfo(IPHONE)).toEqual({ device: "mobile", browser: "Safari", os: "iOS" });
    expect(agentInfo(ANDROID_FB)).toEqual({ device: "mobile", browser: "Facebook (in-app)", os: "Android" });
    expect(agentInfo(WINDOWS)).toEqual({ device: "ordinateur", browser: "Chrome", os: "Windows" });
  });

  it("refuses crawlers, our probes and load tests", () => {
    for (const agent of ["Googlebot/2.1", "aalan-micro-probe/1.0", "k6/0.54 (https://k6.io/)", "site-loadtest/1", "Mozilla/5.0 HeadlessChrome/131"]) expect(CRAWLER.test(agent)).toBe(true);
    expect(CRAWLER.test(IPHONE)).toBe(false);
  });

  it("keeps a country code, or XX", () => {
    expect(countryOf("ma")).toBe("MA");
    expect(countryOf("T1")).toBe("T1");
    expect(countryOf("")).toBe("XX");
    expect(countryOf("<x>")).toBe("XX");
  });
});

describe("audience day model", () => {
  it("builds a day from its hash and ignores unknown fields", () => {
    const day = dayFromHash("2026-12-02", { pv: "5", vi: "2", uv: "2", en: "1", "h:09": "5", "hv:09": "2", "p:/fr": "3", "p:/fr/annonce/x": "2", "src:direct": "2", "e:signup": "1", "es:signup:facebook": "1", "x:y": "9", "e:nope": "4", junk: "1" });
    expect(day).toMatchObject({ pageviews: 5, visits: 2, visitors: 2, engaged: 1 });
    expect(day.hours.pv[9]).toBe(5);
    expect(day.dims.p).toEqual([{ k: "/fr", n: 3 }, { k: "/fr/annonce/x", n: 2 }]);
    expect(day.events.signup).toBe(1);
    expect(day.eventSources.signup).toEqual([{ k: "facebook", n: 1 }]);
  });

  it("sums the tail of a breakdown into « (autres) »", () => {
    expect(topRows(new Map([["a", 5], ["b", 3], ["c", 1], [OTHER, 2]]), 2)).toEqual([{ k: "a", n: 5 }, { k: "b", n: 3 }, { k: OTHER, n: 3 }]);
  });

  it("sums days, a missing or partial document reading as zero", () => {
    const one = dayFromHash("2026-12-01", { pv: "4", vi: "2", "src:google": "2" });
    const two = normalizeDay("2026-12-02", { pageviews: 6, visits: 3, dims: { src: [{ k: "google", n: 1 }, { k: "facebook", n: 2 }] } } as never);
    const sums = sumDays([one, two, normalizeDay("2026-12-03", undefined)]);
    expect(sums.totals).toEqual({ pageviews: 10, visits: 5, visitors: 0, engaged: 0 });
    expect(sums.dims.src).toEqual([{ k: "google", n: 3 }, { k: "facebook", n: 2 }]);
  });
});

describe("attribution fragment", () => {
  it("keeps only campaign tags and click ids, encoded for a fragment", async () => {
    const { attributionFragment } = await import("@/lib/audience/classify");
    expect(attributionFragment("?utm_source=meta&utm_campaign=j10-test&x=1")).toBe(`aud=${encodeURIComponent("utm_source=meta&utm_campaign=j10-test")}`);
    expect(attributionFragment("?page=2")).toBeNull();
    expect(attributionFragment("")).toBeNull();
  });
});
