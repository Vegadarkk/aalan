import "server-only";
import type { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { readCookie } from "@/lib/http/cookies";
import { isClosed, parseOpensAt } from "./gate";
import { hasPreviewPass, hasProInvitePass, PREVIEW_COOKIE, PREVIEW_SECONDS, proInvitePass } from "./preview";

/**
 * The invited shop's pass, given back by an e-mail action link (verification, reset) while the site
 * is closed (2 Dec 2026: the owner opened his verification mail in a browser without the pass and
 * landed on the door). While closed, accounts are only created through a pass, and the link proves
 * the mailbox (plus the account password on another device): the browser that opens it gets the
 * sign-up rooms and the Pro area back, never search, messaging or public listings. A team pass is
 * kept as is; open site, or no invite code configured: nothing set.
 */
export function withInvitePass<T>(request: Request, response: NextResponse<T>, now: Date = new Date()): NextResponse<T> {
  const env = serverEnv();
  const secret = env.PREVIEW_SECRET;
  const code = env.PRO_INVITE_CODE;
  if (!secret || !code || !isClosed(parseOpensAt(env.OPENS_AT), now)) return response;
  const pass = readCookie(request.headers, PREVIEW_COOKIE);
  if (hasPreviewPass(pass, secret) || hasProInvitePass(pass, secret, code)) return response;
  response.cookies.set(PREVIEW_COOKIE, proInvitePass(secret, code), { secure: true, path: "/", httpOnly: true, sameSite: "lax", maxAge: PREVIEW_SECONDS });
  return response;
}
