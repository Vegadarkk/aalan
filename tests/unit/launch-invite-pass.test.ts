import { NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The invited shop's pass, given back by an e-mail action link while the site is closed (2 Dec 2026).
const SECRET = "Z9".repeat(16);
const CODE = "Inv1te".repeat(3);
const BEFORE = new Date("2026-12-05T10:00:00Z");

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("PREVIEW_SECRET", SECRET);
  vi.stubEnv("PRO_INVITE_CODE", CODE);
  vi.stubEnv("OPENS_AT", "2026-12-12T10:00:00Z");
  (await import("@/lib/env")).resetServerEnv();
});
afterEach(() => vi.unstubAllEnvs());

async function grant(cookie?: string, now: Date = BEFORE): Promise<string | null> {
  const { withInvitePass } = await import("@/lib/launch/invite-pass");
  const request = new Request("https://aalan.ma/api/auth/action", { method: "POST", headers: cookie ? { cookie } : {} });
  return withInvitePass(request, NextResponse.json({ ok: true }), now).headers.get("set-cookie");
}

describe("withInvitePass", () => {
  it("gives a browser without a pass the invited shop's pass while the site is closed", async () => {
    const { proInvitePass } = await import("@/lib/launch/preview");
    const cookie = await grant();
    expect(cookie).toContain(`__Host-preview=${proInvitePass(SECRET, CODE)}`);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=lax/i);
  });

  it("keeps a pass already there, the team's one included", async () => {
    const { previewPass, proInvitePass } = await import("@/lib/launch/preview");
    expect(await grant(`__Host-preview=${previewPass(SECRET)}`)).toBeNull();
    expect(await grant(`__Host-preview=${proInvitePass(SECRET, CODE)}`)).toBeNull();
    expect(await grant("__Host-preview=forged")).toContain("__Host-preview=");
  });

  it("sets nothing once the site is open or without an invite code", async () => {
    expect(await grant(undefined, new Date("2026-12-12T10:00:00Z"))).toBeNull();
    vi.stubEnv("PRO_INVITE_CODE", "");
    (await import("@/lib/env")).resetServerEnv();
    expect(await grant()).toBeNull();
  });
});
