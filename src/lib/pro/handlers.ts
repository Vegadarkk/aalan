import "server-only";
import { countAudienceEvent } from "@/lib/audience/counters";
import { requireUser } from "@/lib/auth/guards";
import { uploadIdSchema } from "@/lib/contracts/media";
import { pinsInputSchema, sectionsInputSchema } from "@/lib/contracts/catalog";
import { LOGO_MAX_BYTES, LOGO_TYPES, kybcSignSchema, proShopCardSchema, proAgencySchema, proApplySchema, proCarrierSchema, proHolidaySchema, proRentalSchema, proSocialSchema, rentalCheckSubmitSchema, type ProApplyResponse } from "@/lib/contracts/pro";
import { STOCK_IMPORT_BODY_MAX_BYTES, stockImportRequestSchema } from "@/lib/contracts/stock-import";
import { serverEnv } from "@/lib/env";
import { HttpError, notFound } from "@/lib/http/errors";
import { readCappedBytes } from "@/lib/http/body";
import { readJson } from "@/lib/http/json";
import { json, noContent } from "@/lib/http/route";
import { assertQuotas, DEPOSIT_QUOTAS } from "@/lib/quota/gate";
import { requestIdentity } from "@/lib/rate-limit/keys";
import { enforceLimit } from "@/lib/rate-limit/limiter";
import { chargeMemberDocs } from "@/lib/rate-limit/member-reads";
import { verifyTurnstile } from "@/lib/security/turnstile";
import { completeKybcUpload, deleteKybcUpload, signKybcUpload } from "./kybc-uploads";
import { deleteLogo, updateLogo } from "./logo";
import { submitRentalCheck } from "./rental-check";
import { proSelf, submitApplication, updateAgency, updateCarrier, updateHolidayAgency, updatePins, updateRentalAgency, updateSections, updateShopCard } from "./service";
import { updateSocialLinks } from "./social-links";
import { importStock, stockList } from "./stock-import/service";
import { readShopStats } from "./stats";

// Route handlers of /api/pro/** (phase 7 design §4): requireUser (Origin + CSRF on mutations),
// strict body, per-account limiter before the first Firestore read, Turnstile on the application.

export async function handleApply(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, proApplySchema);
  await enforceLimit("pro.apply.uid", auth.user.uid);
  const ip = requestIdentity(request.headers).ip;
  const check = await verifyTurnstile(input.turnstileToken, { action: "pro-apply", remoteIp: ip, hostname: new URL(serverEnv().SITE_URL).hostname });
  if (!check.ok) throw new HttpError(403, "turnstile_failed");
  const { proId } = await submitApplication({ auth, ip }, input);
  await countAudienceEvent("pro_apply", request.headers);
  const body: ProApplyResponse = { proId, status: "pending_verification" };
  return json(body, { status: 201 });
}

/** POST /api/pro/kybc/uploads: presigned PUT for one KYBC piece (JPEG, PNG or PDF). */
export async function handleKybcSign(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, kybcSignSchema);
  return json(await signKybcUpload({ auth, ip: requestIdentity(request.headers).ip }, input), { status: 201 });
}

/** POST /api/pro/kybc/uploads/{id}/complete: checks the piece and stores it in the private bucket. */
export async function handleKybcComplete(request: Request, rawId: unknown): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  // Limited before the first read, like a photo's complete: a loop of random ids would otherwise
  // spend one Firestore read each.
  await enforceLimit("upload.status.uid", auth.user.uid);
  await chargeMemberDocs(auth.user.uid);
  await assertQuotas(DEPOSIT_QUOTAS);
  const id = uploadIdSchema.safeParse(rawId);
  if (!id.success) throw notFound();
  return json(await completeKybcUpload({ auth, ip: requestIdentity(request.headers).ip }, id.data));
}

/** DELETE /api/pro/kybc/uploads/{id}: removes a piece of the caller that no application under review lists. */
export async function handleKybcDelete(request: Request, rawId: unknown): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const id = uploadIdSchema.safeParse(rawId);
  if (!id.success) throw notFound();
  // Before the first Firestore read, like the photo delete (shared Spark quotas).
  await enforceLimit("upload.delete.uid", auth.user.uid);
  await deleteKybcUpload({ auth, ip: requestIdentity(request.headers).ip }, id.data);
  return noContent();
}

/** GET /api/pro/me: the signed-in account's shop or application. */
export async function handleMe(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  await enforceLimit("pro.read.uid", auth.user.uid);
  await chargeMemberDocs(auth.user.uid);
  return json(await proSelf(auth));
}

/** GET /api/pro/me/stats: the shop's counters (UX audit of the Pro shops, lot 1). */
export async function handleStats(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  await enforceLimit("pro.read.uid", auth.user.uid);
  await chargeMemberDocs(auth.user.uid);
  return json(await readShopStats(auth));
}

/** PUT /api/pro/me: the shop card shown on the storefront (UX audit of the Pro shops, lot 1). */
export async function handleShopCard(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, proShopCardSchema);
  await enforceLimit("pro.agency.uid", auth.user.uid);
  return json(await updateShopCard(auth, input));
}

/** PUT /api/pro/me/agency: the shop's sector and the agency's fee schedule. */
export async function handleAgency(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, proAgencySchema);
  await enforceLimit("pro.agency.uid", auth.user.uid);
  return json(await updateAgency(auth, input));
}

/** PUT /api/pro/me/sections: the storefront's sections (catalogue §5). */
export async function handleSections(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, sectionsInputSchema);
  await enforceLimit("pro.agency.uid", auth.user.uid);
  return json(await updateSections(auth, input));
}

/** PUT /api/pro/me/pins: the listings pinned on the storefront (UX audit lot 3). */
export async function handlePins(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, pinsInputSchema);
  await enforceLimit("pro.agency.uid", auth.user.uid);
  return json(await updatePins(auth, input));
}

/**
 * PUT /api/pro/me/logo: the image itself as the body (Content-Type image/jpeg, png or webp, at
 * most LOGO_MAX_BYTES, read capped); 10 a day, and its bytes count in the daily upload budget.
 */
export async function handleLogoPut(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!(LOGO_TYPES as readonly string[]).includes(type)) throw new HttpError(415, "unsupported_media", "logo must be sent as image/jpeg, image/png or image/webp");
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > LOGO_MAX_BYTES) throw new HttpError(413, "file_too_large", "logo too large");
  await enforceLimit("pro.logo.uid", auth.user.uid);
  const body = await readCappedBytes(request.body, LOGO_MAX_BYTES);
  if (!body) throw new HttpError(413, "file_too_large", "logo too large");
  await enforceLimit("upload.bytes.uid", auth.user.uid, Math.max(1, body.byteLength));
  return json(await updateLogo(auth, body, type));
}

/** DELETE /api/pro/me/logo: back to the shop's emblem. */
export async function handleLogoDelete(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  await enforceLimit("pro.agency.uid", auth.user.uid);
  return json(await deleteLogo(auth));
}

/** PUT /api/pro/me/social: the shop's social links, shown on its storefront. */
export async function handleSocial(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, proSocialSchema);
  await enforceLimit("pro.agency.uid", auth.user.uid);
  return json(await updateSocialLinks(auth, input));
}

/** PUT /api/pro/me/rental: the car rental agency's settings (rental pack §5). */
export async function handleRentalAgency(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, proRentalSchema);
  await enforceLimit("pro.agency.uid", auth.user.uid);
  return json(await updateRentalAgency(auth, input));
}

/** PUT /api/pro/me/holiday: a holiday rental agency's settings (audit L4-02). */
export async function handleHolidayAgency(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, proHolidaySchema);
  await enforceLimit("pro.agency.uid", auth.user.uid);
  return json(await updateHolidayAgency(auth, input));
}

/** PUT /api/pro/me/carrier: a Europe–Morocco carrier's settings and price list (transporteurs/spec.md §3). */
export async function handleCarrier(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, proCarrierSchema);
  await enforceLimit("pro.agency.uid", auth.user.uid);
  return json(await updateCarrier(auth, input));
}

/** POST /api/pro/me/rental/check: sends the licence decision for its check (decision 5). */
export async function handleRentalCheck(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, rentalCheckSubmitSchema);
  // The shop is read before the check's own daily limiter.
  await chargeMemberDocs(auth.user.uid);
  return json(await submitRentalCheck(auth, input));
}

/** GET /api/pro/stock: the shop's listings with a stock reference (Concession pack). */
export async function handleStock(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  await enforceLimit("listing.owner.read.uid", auth.user.uid);
  return json(await stockList(auth));
}

/**
 * POST /api/pro/stock/import: preview (20 a day, writes nothing) or apply (10 a day, under the
 * deposit quota gate) of a stock file; the listings read are charged to listing.owner.read.uid.
 */
export async function handleStockImport(request: Request): Promise<Response> {
  const auth = await requireUser(request, { mutation: true });
  const input = await readJson(request, stockImportRequestSchema, STOCK_IMPORT_BODY_MAX_BYTES);
  await enforceLimit(input.mode === "apply" ? "pro.import.uid" : "pro.import.preview.uid", auth.user.uid);
  if (input.mode === "apply") await assertQuotas(DEPOSIT_QUOTAS);
  await enforceLimit("listing.owner.read.uid", auth.user.uid);
  return json(await importStock({ auth, ip: requestIdentity(request.headers).ip }, input));
}
