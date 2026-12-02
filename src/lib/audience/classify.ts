// Audience measurement (owner, 2 Dec 2026): what one page view tells, reduced to coarse labels
// before anything is counted. Pure functions, shared by the hit route and the tests. No value kept
// here can single a person out: a normalized path, a source name, a referring host, a country code
// and device / browser / OS families. The IP and the full user agent never leave the request.

export const OTHER = "(autres)";

/** Query parameters that say where a visit comes from (campaign tags, ad click ids). */
export const ATTRIBUTION_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "gclid", "gbraid", "wbraid", "ttclid"] as const;
/** Fragment that carries them across the proxy's query-stripping redirect: `#aud=<query>`. */
export const ATTRIBUTION_FRAGMENT = "aud=";

/**
 * The attribution part of a query string, for the fragment of a redirect that drops the query
 * (ISR pages, src/proxy.ts): the fragment never reaches a server or the edge cache, and the
 * audience beacon reads it then removes it. Null when the query carries none.
 */
export function attributionFragment(search: string): string | null {
  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const name of ATTRIBUTION_PARAMS) {
    const value = params.get(name);
    if (value) kept.set(name, value.slice(0, 100));
  }
  const query = kept.toString();
  return query === "" ? null : `${ATTRIBUTION_FRAGMENT}${encodeURIComponent(query)}`;
}
export const DIRECT = "direct";

const PATH_MAX = 120;
const LABEL_MAX = 60;
const HOST_MAX = 80;

/** A path of the site, without query or fragment, or null when it is not one (forged, admin, API). */
export function normalizePath(raw: string): string | null {
  let path = raw.split(/[?#]/, 1)[0] ?? "";
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (/^\/(?:api|_next|admin)(?:\/|$)/.test(path)) return null;
  if (!/^\/[A-Za-z0-9\-._~%/]*$/.test(path)) return null;
  return path.length > PATH_MAX ? `${path.slice(0, PATH_MAX)}…` : path;
}

/** A short lowercase label (UTM value): letters, digits and . _ - only, or null. */
export function cleanLabel(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = raw
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[\s+]+/g, "-")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, LABEL_MAX);
  return value === "" ? null : value;
}

/** The host of an http(s) referrer, without "www." (null when absent or not a URL). */
export function referrerHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return host === "" || host.length > HOST_MAX ? null : host;
  } catch {
    return null;
  }
}

/** Known referrers, by host suffix: the source name of a visit without UTM. */
const KNOWN_SOURCES: readonly [RegExp, string][] = [
  [/(^|\.)google\.[a-z.]+$/, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)(duckduckgo\.com|search\.yahoo\.com|yandex\.[a-z]+|ecosia\.org|search\.brave\.com|qwant\.com)$/, "autres-moteurs"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|m\.facebook\.com|l\.facebook\.com|lm\.facebook\.com)$/, "facebook"],
  [/(^|\.)(instagram\.com|l\.instagram\.com)$/, "instagram"],
  [/(^|\.)(tiktok\.com)$/, "tiktok"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)(t\.co|x\.com|twitter\.com)$/, "x"],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, "whatsapp"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, "linkedin"],
  [/(^|\.)(snapchat\.com)$/, "snapchat"],
  [/(^|\.)(mail\.google\.com|outlook\.live\.com|outlook\.office\.com|mail\.yahoo\.com)$/, "e-mail"],
];

/** Hosts of the site itself: never a referrer (an internal page, or a return from the door page). */
export function isOwnHost(host: string, siteHosts: readonly string[]): boolean {
  return siteHosts.some((own) => host === own || host.endsWith(`.${own}`));
}

export interface Attribution {
  /** The visit's source: utm_source, else an ad click id, else the referrer's name or host, else "direct". */
  source: string;
  /** External referring host, when there is one. */
  referrer: string | null;
  /** "source / medium / campaign" when the URL carries UTM parameters. */
  campaign: string | null;
}

/**
 * Where a visit comes from. `search` is the landing URL's query string (UTM and click ids),
 * `referrer` the document's referrer; `siteHosts` the site's own hosts.
 */
export function attribute(search: string | null | undefined, referrer: string | null | undefined, siteHosts: readonly string[]): Attribution {
  const params = new URLSearchParams(search && search.length <= 1024 ? search : "");
  const host = referrerHost(referrer);
  const external = host && !isOwnHost(host, siteHosts) ? host : null;
  const utmSource = cleanLabel(params.get("utm_source"));
  const utmMedium = cleanLabel(params.get("utm_medium"));
  const utmCampaign = cleanLabel(params.get("utm_campaign"));
  const campaign = utmSource || utmMedium || utmCampaign ? `${utmSource ?? "-"} / ${utmMedium ?? "-"} / ${utmCampaign ?? "-"}` : null;
  let source: string | null = utmSource;
  if (!source && params.has("fbclid")) source = "facebook";
  if (!source && (params.has("gclid") || params.has("gbraid") || params.has("wbraid"))) source = "google-ads";
  if (!source && params.has("ttclid")) source = "tiktok";
  if (!source && external) source = KNOWN_SOURCES.find(([pattern]) => pattern.test(external))?.[1] ?? external;
  return { source: source ?? DIRECT, referrer: external, campaign };
}

export type DeviceType = "mobile" | "tablette" | "ordinateur";

export interface AgentInfo {
  device: DeviceType;
  browser: string;
  os: string;
}

/** Crawlers, previews and headless browsers: never counted. */
export const CRAWLER = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|facebookexternalhit|embedly|whatsapp\/|curl|wget|python-|node-fetch|axios|k6\/|probe|loadtest|playwright|puppeteer|selenium/i;

/** Device, browser and OS families of a user agent (in-app browsers of the social networks named). */
export function agentInfo(agent: string): AgentInfo {
  const device: DeviceType = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(agent) ? "tablette" : /Mobi|iPhone|iPod|Android|Windows Phone/i.test(agent) ? "mobile" : "ordinateur";
  let browser = "Autre";
  if (/FBAN|FBAV|FB_IAB/.test(agent)) browser = "Facebook (in-app)";
  else if (/Instagram/.test(agent)) browser = "Instagram (in-app)";
  else if (/BytedanceWebview|musical_ly|TikTok/i.test(agent)) browser = "TikTok (in-app)";
  else if (/Snapchat/.test(agent)) browser = "Snapchat (in-app)";
  else if (/Edg(?:e|A|iOS)?\//.test(agent)) browser = "Edge";
  else if (/OPR\/|Opera/.test(agent)) browser = "Opera";
  else if (/SamsungBrowser/.test(agent)) browser = "Samsung Internet";
  else if (/Firefox|FxiOS/.test(agent)) browser = "Firefox";
  else if (/Chrome|CriOS|Chromium/.test(agent)) browser = "Chrome";
  else if (/Safari/.test(agent)) browser = "Safari";
  let os = "Autre";
  if (/Windows/.test(agent)) os = "Windows";
  else if (/iPhone|iPad|iPod/.test(agent)) os = "iOS";
  else if (/Android/.test(agent)) os = "Android";
  else if (/CrOS/.test(agent)) os = "ChromeOS";
  else if (/Mac OS X|Macintosh/.test(agent)) os = "macOS";
  else if (/Linux/.test(agent)) os = "Linux";
  return { device, browser, os };
}

/** Cloudflare's country of the request (ISO 3166 alpha-2), "XX" when unknown. */
export function countryOf(header: string | null | undefined): string {
  const value = (header ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(value) && value !== "XX" ? value : value === "T1" ? "T1" : "XX";
}
