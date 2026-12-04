import "server-only";
import type { LaunchOffer } from "@/config/pricing";
import { getFlags, getPricing } from "@/lib/config/runtime";
import { launchOfferWithPhoneCheck, phoneVerificationOpen } from "@/lib/phone-verify/config";

/**
 * `config/pricing`'s launch offer as it applies now: while the phone check is off (config/flags), an
 * individual's place asks for no verified number (owner, 4 Dec 2026). Every reader of the condition
 * (the grant, the pages, the opening-list e-mails) goes through here.
 */
export async function currentLaunchOffer(): Promise<LaunchOffer> {
  const [pricing, flags] = await Promise.all([getPricing(), getFlags()]);
  return launchOfferWithPhoneCheck(pricing.launchOffer, phoneVerificationOpen(flags));
}
