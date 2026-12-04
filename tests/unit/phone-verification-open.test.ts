import { describe, expect, it } from "vitest";
import { DEFAULT_FLAGS } from "@/config/flags";
import { DEFAULT_PRICING } from "@/config/pricing";
import { parseEnv } from "@/lib/env";
import { launchOfferWithPhoneCheck, phoneVerificationOpen } from "@/lib/phone-verify/config";

// WhatsApp check parked for the opening (owner, 4 Dec 2026): validation by e-mail only, switch in
// config/flags, and an individual's launch place no longer waits for a number meanwhile.

const whatsapp = parseEnv({ WHATSAPP_DISPLAY_NUMBER: "+212 600 000 000", WHATSAPP_APP_SECRET: "wa-secret", WHATSAPP_PHONE_NUMBER_ID: "123" }).env;

describe("the phone check switch", () => {
  it("is off by default, on only with the flag and the credentials", () => {
    expect(DEFAULT_FLAGS.phoneVerificationEnabled).toBe(false);
    expect(phoneVerificationOpen(DEFAULT_FLAGS, whatsapp)).toBe(false);
    expect(phoneVerificationOpen({ phoneVerificationEnabled: true }, whatsapp)).toBe(true);
    expect(phoneVerificationOpen({ phoneVerificationEnabled: true }, parseEnv({ APP_ENV: "staging" }).env)).toBe(false);
  });

  it("drops the launch place's number condition while the check is off", () => {
    const offer = { ...DEFAULT_PRICING.launchOffer, individual: { credits: 30, days: 90, requirePhone: true } };
    expect(launchOfferWithPhoneCheck(offer, false).individual.requirePhone).toBe(false);
    expect(launchOfferWithPhoneCheck(offer, true)).toBe(offer);
    const relaxed = { ...offer, individual: { ...offer.individual, requirePhone: false } };
    expect(launchOfferWithPhoneCheck(relaxed, true)).toBe(relaxed);
  });
});
