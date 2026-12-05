// Pre-opening gate (owner, 5 Nov 2026): production goes online about ten days before the site
// opens, while the social-media campaign runs. Until OPENS_AT the site is closed: the home page of
// each locale shows the welcome door, shut, with a countdown (src/app/[locale]/(closed)/ouverture);
// every other page goes to it, except the legal texts and the procedures guide; the public API
// answers 503, except health, runtime config, CSP reports, the preview pass and the providers'
// webhooks. No sign-up, no listing
// (owner's card: "Non, tout fermé"). Sign-up opens SIGNUP_LEAD_MS before OPENS_AT (owner's card,
// 16 Nov 2026: "Oui, inscriptions à J-1"): accounts, sign-in, settings, phone check and the Pro
// application pass; listings, search and messaging stay closed until OPENS_AT. The admin host is
// never gated. Unset or past OPENS_AT: open.
// A preview pass (src/lib/launch/preview.ts) lets the team through before the opening, and a Pro
// invitation pass (owner's card, 24 Nov 2026) lets invited shops in early: the sign-up rooms plus
// posting and their stock, so their shop is full at the opening. Search, messaging, favorites and
// every public listing or shop page stay closed until OPENS_AT; publishing while closed is kept to
// validated Pros by the listings service (src/lib/launch/early.ts).
// Pure and environment-free: imported by the proxy, the closed page and the tests.

/** Path segment of the closed home page, reached only by the proxy's rewrite of /{locale}. */
export const OPENING_SEGMENT = "ouverture";

/**
 * OPENS_AT: an ISO 8601 date and time with its offset ("2026-11-20T10:00:00+01:00" or "...Z"),
 * minutes at least. Anything else is refused (env.ts fails the start), so a typo never decides.
 */
const OPENS_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** The opening instant, or null when unset or invalid (the site is then open). */
export function parseOpensAt(raw: string | undefined): Date | null {
  const value = raw?.trim();
  if (!value || !OPENS_AT_PATTERN.test(value)) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** Whether OPENS_AT holds a value parseOpensAt refuses. */
export function invalidOpensAt(raw: string | undefined): boolean {
  return Boolean(raw?.trim()) && parseOpensAt(raw) === null;
}

/** Sign-up opens this long before the opening (owner, 16 Nov 2026: J-1). */
export const SIGNUP_LEAD_MS = 24 * 3_600_000;

/** closed: only the door; signup: accounts too (the day before); open: everything. */
export type LaunchPhase = "closed" | "signup" | "open";

export function launchPhase(opensAt: Date | null, now: Date = new Date()): LaunchPhase {
  if (!isClosed(opensAt, now) || !opensAt) return "open";
  return now.getTime() >= opensAt.getTime() - SIGNUP_LEAD_MS ? "signup" : "closed";
}

/** True before the opening instant. */
export function isClosed(opensAt: Date | null, now: Date = new Date()): boolean {
  return opensAt !== null && now.getTime() < opensAt.getTime();
}

/**
 * Page segments still served while closed: the legal texts (mentions, CGU, privacy, cookies) and
 * the admin procedures guide, its rubrics included (owner, 11 Nov 2026: the guide opens before the
 * site so search engines index it early; sign-up, listings and the API stay closed), and the
 * opening list's unsubscribe page (owner, 16 Nov 2026: its e-mails start 7 days before the opening),
 * and the e-mail action links (2 Dec 2026): a mail app or another browser has no pass, and the link
 * gives an invited shop's pass back once it has proved the account (src/lib/launch/invite-pass.ts).
 */
export const OPEN_PAGE_SEGMENTS: ReadonlySet<string> = new Set(["legal", "demarches", "liste-ouverture", "action"]);

/**
 * Public API paths still served while closed: health (uptime probe), the browser's config, CSP
 * reports, the preview pass, the providers' webhooks (Stripe, RevenueCat, mail, WhatsApp), the
 * sign-out (a session from before the gate can always end), the opening list (owner, 12 Nov
 * 2026: the door takes e-mail sign-ups, src/lib/newsletter) and the audience beacon (owner, 2 Dec
 * 2026: the campaigns land on the door, src/lib/audience) and the e-mail action links' code check
 * (one-time codes, rate limited; see OPEN_PAGE_SEGMENTS), and the footer's static directory
 * (config and catalogs only, fetched by every page's footer: a 503 there was console noise), and
 * the local stand-in for R2 (APP_ENV=dev only, signed PUTs; anywhere else the route answers 404,
 * and the real R2 is never behind this gate).
 */
const OPEN_API = /^\/api\/(?:health|config|csp-report|preview|auth\/(?:logout|action)|footer-directory\/[a-z]{2,3}|webhooks\/[a-z]+|newsletter\/(?:subscribe|confirm|unsubscribe)|stats\/hit|dev\/storage\/[a-z0-9-]{1,63}\/[A-Za-z0-9._\/-]{1,512})\/?$/;

/**
 * Pages added the day before the opening (owner, 16 Nov 2026): sign-in and sign-up, the account
 * settings and phone check, the Pro area (application, KYBC, shop card)
 * and the anti-robot challenge. Posting, search, messaging and favorites wait for OPENS_AT.
 */
export const SIGNUP_PAGE_SEGMENTS: ReadonlySet<string> = new Set(["connexion", "inscription", "mot-de-passe-oublie", "parametres", "verifications", "pro", "anti-robot"]);

/**
 * API added the day before the opening: every /api/auth and /api/account route, the Pro
 * application, its KYBC pieces and the shop's own settings (/api/pro/me/**), and the challenge
 * pass. Not /api/pro/stock, fleet or departures (they publish), nor the listings, uploads, wallet
 * or billing routes.
 */
const SIGNUP_API = /^\/api\/(?:auth\/[a-z]+(?:\/[a-z]+)?|account\/[a-z]+|pro\/apply|pro\/me(?:\/[a-z]+){0,2}|pro\/kybc\/uploads(?:\/[A-Za-z0-9_-]{1,64}(?:\/complete)?)?|challenge\/pass)\/?$/;

/**
 * Pages added for an invited shop (on top of the sign-up ones): posting and the seller's listings,
 * and the pages a shop reads before applying (owner, 5 Dec 2026): prices, the Pro offer, the help
 * centre and its contact page (/aide/contact). The help assistant's API stays closed.
 */
export const PRO_INVITE_PAGE_SEGMENTS: ReadonlySet<string> = new Set(["deposer", "mes-annonces", "tarifs", "professionnels", "aide"]);

const ID = "[A-Za-z0-9_-]{1,64}";
/**
 * API added for an invited shop: drafts and the seller's own listings with their owner actions
 * (not the buyer's phone reveal, boost options or payment links), photo uploads, the owner's
 * private photos, the stock import, the fleet and the departures. Each still checks its session.
 */
const PRO_INVITE_API = new RegExp(
  `^/api/(?:listings(?:/mine)?|listings/${ID}(?:/(?:availability|duplicate|pause|publish|renew|resume|section|sold|stock|preview|promo))?|uploads/sign|uploads/${ID}(?:/complete)?|owner-media/listings/${ID}/[A-Za-z0-9_.-]{1,96}|pro/stock(?:/import)?|pro/fleet|pro/departures(?:/${ID}(?:/space)?)?)/?$`,
);

/** What a closed-site request may reach: the door only, the sign-up rooms (J-1), or an invited shop's. */
export type GateAccess = Exclude<LaunchPhase, "open"> | "pro";

export type ClosedDecision =
  /** Served as is. */
  | { kind: "pass" }
  /** /{locale}: rendered by the closed home page. */
  | { kind: "closed-home"; locale: string }
  /** Any other page: sent to /{locale}. */
  | { kind: "redirect-home"; locale: string }
  /** Public API: 503. */
  | { kind: "closed-api" };

/**
 * What a public-host request becomes while the site is closed, for a pathname already carrying
 * its locale (the proxy runs the locale routing first); `access` "signup" adds the sign-up pages
 * and API of the day before, "pro" (an invited shop) adds posting on top of them. `locale`: the first segment when it is
 * one of `locales`, else the default.
 */
export function closedDecision(pathname: string, locales: readonly string[], fallbackLocale: string, access: GateAccess = "closed"): ClosedDecision {
  const pro = access === "pro";
  const signup = pro || access === "signup";
  if (pathname.startsWith("/api/")) {
    return OPEN_API.test(pathname) || (signup && SIGNUP_API.test(pathname)) || (pro && PRO_INVITE_API.test(pathname)) ? { kind: "pass" } : { kind: "closed-api" };
  }
  const [, first = "", segment = ""] = pathname.split("/");
  const locale = locales.includes(first) ? first : fallbackLocale;
  if (!locales.includes(first)) return { kind: "redirect-home", locale };
  if (segment === "") return { kind: "closed-home", locale };
  if (OPEN_PAGE_SEGMENTS.has(segment) || (signup && SIGNUP_PAGE_SEGMENTS.has(segment)) || (pro && PRO_INVITE_PAGE_SEGMENTS.has(segment))) return { kind: "pass" };
  return { kind: "redirect-home", locale };
}

/** Whole time left, split for the countdown; zeros once the instant has passed. */
export function timeLeft(opensAt: number, now: number): { days: number; hours: number; minutes: number; seconds: number; total: number } {
  const total = Math.max(0, Math.floor((opensAt - now) / 1000));
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor((total % 86_400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
    total,
  };
}
