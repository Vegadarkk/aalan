import "server-only";
import type { FlagsConfig } from "@/config/flags";
import type { LaunchOffer } from "@/config/pricing";
import { serverEnv, type ServerEnv } from "@/lib/env";

// WhatsApp inbound verification configuration (§9). Deployed environments need the real number
// (RECOMMENDED_DEPLOYED: a startup warning, then the feature answers 503); development falls back
// to a placeholder number, but the webhook credentials are always required: without them no
// inbound message could ever complete a challenge, so starting one would mislead the user.

/** Development placeholder, digits only (wa.me target); never a real subscriber. */
export const DEV_DISPLAY_NUMBER = "212600000000";

/** Aalan's WhatsApp number in international format, digits only, or undefined when unset. */
export function whatsappDisplayNumber(env: ServerEnv = serverEnv()): string | undefined {
  if (env.WHATSAPP_DISPLAY_NUMBER) return env.WHATSAPP_DISPLAY_NUMBER.replace(/\D/g, "") || undefined;
  return env.APP_ENV === "dev" ? DEV_DISPLAY_NUMBER : undefined;
}

/** True when a challenge can be started and completed: display number, app secret and phone number id. */
export function isPhoneVerificationConfigured(env: ServerEnv = serverEnv()): boolean {
  return Boolean(whatsappDisplayNumber(env)) && Boolean(env.WHATSAPP_APP_SECRET) && Boolean(env.WHATSAPP_PHONE_NUMBER_ID);
}

/**
 * The phone check is offered: configured and switched on in `config/flags` (phoneVerificationEnabled,
 * off for the opening). Off, the pages say so, POST /api/auth/phone/start answers 503 and the legal
 * texts leave Meta out; a number verified earlier keeps its badge.
 */
export function phoneVerificationOpen(flags: Pick<FlagsConfig, "phoneVerificationEnabled">, env: ServerEnv = serverEnv()): boolean {
  return flags.phoneVerificationEnabled && isPhoneVerificationConfigured(env);
}

/** The launch offer as it applies now: no verified number is asked for while the check is off. */
export function launchOfferWithPhoneCheck(offer: LaunchOffer, phoneOpen: boolean): LaunchOffer {
  return offer.individual.requirePhone && !phoneOpen ? { ...offer, individual: { ...offer.individual, requirePhone: false } } : offer;
}
