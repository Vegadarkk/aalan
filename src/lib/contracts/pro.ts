import { z } from "@/lib/zod";
import type { ShopSection } from "@/lib/contracts/catalog";
import { turnstileTokenSchema } from "@/lib/contracts/auth";
import { citySlugSchema, regionCodeSchema } from "@/lib/contracts/listings";
import { KYBC_DECLARED_TYPES, MAX_UPLOAD_BYTES, uploadIdSchema, type KybcDeclaredType } from "@/lib/contracts/media";
import { SOCIAL_INPUT_MAX, SOCIAL_NETWORKS, type SocialNetwork } from "@/config/social-links";
import { BANNER_KEYS, type BannerKey } from "@/config/storefront";
import { KYBC_MAX_PIECES, KYBC_MIN_PIECES, proLegalSchema } from "@/lib/pro/kybc";
import {
  AGENCY_FEE_SCHEDULE_MAX,
  PHONE_CHECK_OUTCOMES,
  PRO_ADDRESS_MAX,
  PRO_WEBSITE_MAX,
  openingHoursSchema,
  type OpeningHours,
  PRO_DESCRIPTION_MAX,
  PRO_NAME_MAX,
  PRO_REGISTRY_SOURCES,
  PRO_SECTORS,
  RENTAL_CHECK_REASON_MAX,
  rentalAgencySchema,
  holidayAgencySchema,
  carrierSchema,
  type CarrierSettings,
  type HolidayAgency,
  type PhoneCheckOutcome,
  type ProSector,
  type RentalAgency,
  type RentalCheckIssue,
  type RentalCheckStatus,
} from "@/lib/pro/profile-schema";
import type { SocialLinkIssue } from "@/lib/pro/social-links-rules";

// Pro application (phase 7 design §4): POST /api/pro/apply. Client-safe contract shared by the
// wizard and the route. The KYBC pieces are uploads (purpose `kyb`) the applicant signed before.

export const proApplySchema = z
  .object({
    name: z.string().trim().min(2).max(PRO_NAME_MAX),
    description: z.string().trim().max(PRO_DESCRIPTION_MAX).default(""),
    regionCode: regionCodeSchema,
    citySlug: citySlugSchema,
    legal: proLegalSchema,
    /**
     * Mobile a moderator calls during the review, required while the account has no verified
     * number and the WhatsApp check is unavailable (`ProMeResponse.phoneVerification` "call").
     */
    phone: z.string().trim().max(32).optional(),
    uploadIds: z.array(z.string().min(1).max(64)).min(KYBC_MIN_PIECES).max(KYBC_MAX_PIECES),
    /** Compliance commitment (§7 art. 30-inspired traceability): must be ticked. */
    complianceCommitment: z.literal(true),
    /** The activity chosen with the application (journey review 2026-10-29): a general shop by default. */
    sector: z.enum(PRO_SECTORS).default("general"),
    /** The agency commitments of `sector` (src/lib/pro/commitments.ts), ticked: required for an agency sector. */
    sectorCommitment: z.literal(true).optional(),
    turnstileToken: turnstileTokenSchema,
  })
  .strict();
export type ProApplyInput = z.infer<typeof proApplySchema>;

export interface ProApplyResponse {
  proId: string;
  status: "pending_verification";
}

// Back office (admin.aalan.ma/pros): the KYBC queue and the moderator's decision. `submittedAt`
// pins the application the moderator reviewed: a resubmission meanwhile answers 409.

export { PRO_REGISTRY_SOURCES };
export const PRO_REJECT_REASON_MIN = 10;
export const PRO_REJECT_REASON_MAX = 1000;

export const proDecisionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("verify"),
      /** Register the moderator checked the identifiers against. */
      registrySource: z.enum(PRO_REGISTRY_SOURCES),
      submittedAt: z.iso.datetime({ offset: true }),
      /** The activity as the moderator corrected it (B13); absent keeps the one applied for. */
      sector: z.enum(PRO_SECTORS).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("reject"),
      /** Sent to the applicant as written: motivated and specific. */
      reason: z.string().trim().min(PRO_REJECT_REASON_MIN).max(PRO_REJECT_REASON_MAX),
      submittedAt: z.iso.datetime({ offset: true }),
    })
    .strict(),
]);
export type ProDecisionInput = z.infer<typeof proDecisionSchema>;

/**
 * POST /api/admin/pros/{proId}/rental-check (decision 5): a moderator decides a car rental
 * agency's licence document the AI check left in doubt. `submittedAt` pins the document reviewed.
 */
export const RENTAL_CHECK_REASON_MIN = 10;
export const rentalCheckDecisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("verify"), submittedAt: z.iso.datetime({ offset: true }) }).strict(),
  z
    .object({
      action: z.literal("reject"),
      /** Shown to the agency as written. */
      reason: z.string().trim().min(RENTAL_CHECK_REASON_MIN).max(RENTAL_CHECK_REASON_MAX),
      submittedAt: z.iso.datetime({ offset: true }),
    })
    .strict(),
]);
export type RentalCheckDecisionInput = z.infer<typeof rentalCheckDecisionSchema>;
export interface RentalCheckDecisionResponse {
  proId: string;
  status: RentalCheckStatus;
}

/** A licence document waiting for a moderator (admin.aalan.ma/pros). */
export interface RentalCheckQueueItem {
  proId: string;
  name: string;
  agrementRef: string;
  issues: RentalCheckIssue[];
  /** ISO. */
  submittedAt: string;
}

/** The licence check as the back office shows it: the agency's view plus what Claude read. */
export interface RentalCheckReview extends RentalCheckView {
  uploadId: string;
  /** Reference the document is checked against (the settings' reference when it was sent). */
  agrementRef: string;
  issues: RentalCheckIssue[];
  /** What Claude read on the document; null when it did not run. */
  extracted: { companyName: string; ice: string; reference: string; decisionDate: string; signs: string[]; note: string } | null;
  piece: ProReviewPiece | null;
}

/**
 * POST /api/admin/pros/{proId}/phone: the moderator called the applicant's number during the
 * review (while the WhatsApp check is unavailable). `verified` marks the number verified on the
 * account, which the verify decision needs; the other outcomes are recorded and the application
 * waits. `phone` replaces the declared number when the applicant corrected it on the call.
 */
export const proPhoneCheckSchema = z
  .object({
    outcome: z.enum(PHONE_CHECK_OUTCOMES),
    phone: z.string().trim().max(32).optional(),
    /** For the next moderator; nothing about the applicant beyond the call itself. */
    note: z.string().trim().max(200).optional(),
  })
  .strict();
export type ProPhoneCheckInput = z.infer<typeof proPhoneCheckSchema>;

export interface ProPhoneCheckResponse {
  proId: string;
  outcome: PhoneCheckOutcome;
  /** The account's badge after the check. */
  phoneVerified: boolean;
  /** The number was taken away from another account (told by e-mail), like the WhatsApp path. */
  transferred: boolean;
}

export interface ProQueueItem {
  proId: string;
  name: string;
  legalForm: string;
  citySlug: string;
  ice: string;
  iceFormatOk: boolean;
  pieces: number;
  owner: { displayName: string; publicId: string } | null;
  /** ISO. */
  submittedAt: string;
}

export interface ProQueueResponse {
  items: ProQueueItem[];
  hasMore: boolean;
}

export interface ProReviewPiece {
  id: string;
  status: string;
  declaredType: string;
  size: number | null;
}

export interface ProReview {
  proId: string;
  name: string;
  slug: string;
  description: string;
  regionCode: string;
  citySlug: string;
  /** Business sector chosen with the application (a general shop when none). */
  sector: ProSector;
  /** The sectors the moderator may set at the verification (B13). */
  correctableSectors: ProSector[];
  legal: Record<string, string>;
  kybc: {
    status: string;
    iceFormatOk: boolean;
    submittedAt: string | null;
    rejectReason: string | null;
    registrySource: string | null;
    /** Validation withdrawn by an admin (P2-10): when (ISO) and the statement sent to the Pro. */
    withdrawnAt: string | null;
    withdrawReason: string | null;
    /** The moderator's last call to the applicant's number (ISO `at`). */
    phoneCheck: { at: string; by: string; outcome: PhoneCheckOutcome; phone: string; note: string | null } | null;
  };
  lifecycle: string;
  plan: string;
  planSource: string;
  /** Verified, but the claims grant or the listings retag failed: verify again reruns them. */
  effectsPending: boolean;
  owner: {
    uid: string;
    displayName: string;
    publicId: string;
    status: string;
    emailVerified: boolean;
    phoneVerified: boolean;
    /** E.164 the applicant declared for the moderator's call, while the account has no verified number. */
    phoneToCheck: string | null;
    createdAt: string;
  } | null;
  pieces: ProReviewPiece[];
  /** Car rental agency licence check (decision 5), null when the agency never sent a document. */
  rentalCheck: RentalCheckReview | null;
  /** Staff notes on the shop, newest first (P2-10). */
  notes: ProStaffNoteView[];
}

export interface ProStaffNoteView {
  at: string;
  /** The staff member's display name when written. */
  by: string;
  text: string;
}

// Lifecycle of a validated shop in the back office (zone 7 audit P2-10): a staff note, or the
// correction of its activity, each with its text in the audit log. Suspension and closure go
// through a motivated decision on the owner's account (statement of reasons, appeal, ladder).

export const PRO_NOTE_MAX = 500;
export const PRO_NOTES_KEPT = 20;
export const PRO_LIFECYCLE_REASON_MIN = 10;

export const proLifecycleActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("note"), text: z.string().trim().min(3).max(PRO_NOTE_MAX) }).strict(),
  z.object({ action: z.literal("sector"), sector: z.enum(PRO_SECTORS), reason: z.string().trim().min(PRO_LIFECYCLE_REASON_MIN).max(PRO_NOTE_MAX) }).strict(),
]);
export type ProLifecycleAction = z.infer<typeof proLifecycleActionSchema>;

export interface ProLifecycleResponse {
  proId: string;
  sector: ProSector;
  notes: ProStaffNoteView[];
}

export const PRO_LIFECYCLE_ADMIN_API = (proId: string) => `/api/admin/pros/${proId}/lifecycle`;

// Validation withdrawn (zone 7 audit P2-10, owner decision 2026-11-04): an admin sends a validated
// shop back to a new KYBC review. `statement` is mailed to the Pro and shown in their space; `note`
// stays with the team (record notes and audit log). `lifecycle` pins the state the page showed.

export const PRO_WITHDRAW_STATEMENT_MIN = 20;
export const PRO_WITHDRAW_STATEMENT_MAX = 1000;

export const proWithdrawSchema = z
  .object({
    statement: z.string().trim().min(PRO_WITHDRAW_STATEMENT_MIN).max(PRO_WITHDRAW_STATEMENT_MAX),
    note: z.string().trim().min(PRO_LIFECYCLE_REASON_MIN).max(PRO_NOTE_MAX),
    lifecycle: z.enum(["verified", "active", "grace", "downgraded"]),
  })
  .strict();
export type ProWithdrawInput = z.infer<typeof proWithdrawSchema>;

export interface ProWithdrawResponse {
  proId: string;
  lifecycle: "revalidation_required";
  /** Published listings paused until the new validation. */
  paused: number;
}

export const PRO_WITHDRAW_ADMIN_API = (proId: string) => `/api/admin/pros/${proId}/withdraw`;

export interface ProDecisionResponse {
  proId: string;
  lifecycle: string;
  /** Listings of the owner retagged as Pro (verify only). */
  retagged: number;
  /** The claims grant or the retag failed after the commit: the nightly sync reruns them, or verify again. */
  effectsPending: boolean;
}

// KYBC pieces (design §4): POST /api/pro/kybc/uploads signs a presigned PUT to the quarantine
// bucket; POST /api/pro/kybc/uploads/{id}/complete checks the bytes and moves the piece to the
// private bucket; DELETE /api/pro/kybc/uploads/{id} removes a piece no pending application lists.
// The piece's upload id then goes in the application's `uploadIds`. The photo routes
// (/api/uploads/**) never see these uploads.

export const PRO_API = {
  apply: "/api/pro/apply",
  me: "/api/pro/me",
  agency: "/api/pro/me/agency",
  sections: "/api/pro/me/sections",
  /** PUT: the listings pinned on the storefront (« Sélection de la boutique »). */
  pins: "/api/pro/me/pins",
  /** PUT (the image itself as the body) / DELETE: the shop's logo. */
  logo: "/api/pro/me/logo",
  rental: "/api/pro/me/rental",
  /** PUT ProHolidayInput -> ProHolidayResponse: a holiday rental agency's settings (audit L4-02). */
  holiday: "/api/pro/me/holiday",
  /** PUT ProCarrierInput -> ProCarrierResponse: a Europe–Morocco carrier's settings and price list (transporteurs/spec.md §3). */
  carrier: "/api/pro/me/carrier",
  rentalCheck: "/api/pro/me/rental/check",
  social: "/api/pro/me/social",
  /** PUT: the shop card (presentation FR/AR, city, address, hours, contact, website, banner). */
  card: "/api/pro/me",
  /** GET: the shop's counters of the last 7 and 30 days (written each night). */
  stats: "/api/pro/me/stats",
  kybcSign: "/api/pro/kybc/uploads",
  kybcComplete: (id: string) => `/api/pro/kybc/uploads/${id}/complete`,
  kybcDelete: (id: string) => `/api/pro/kybc/uploads/${id}`,
} as const;

/** PUT /api/pro/me/agency (Agence pack design §3): the shop's sector and, for an agency, its fee schedule. */
export const proAgencySchema = z
  .object({
    sector: z.enum(PRO_SECTORS),
    feeSchedule: z.string().trim().max(AGENCY_FEE_SCHEDULE_MAX),
    /** The agency commitments of `sector` (src/lib/pro/commitments.ts), ticked: required to become an agency. */
    acceptCommitments: z.literal(true).optional(),
  })
  .strict();
export type ProAgencyInput = z.infer<typeof proAgencySchema>;
export type ProAgencyResponse = Omit<ProAgencyInput, "acceptCommitments">;

/**
 * PUT /api/pro/me/social: the shop's social links, replaced whole; each value is a handle,
 * "@handle" or the profile address (src/config/social-links.ts). An empty list removes them.
 */
export const proSocialSchema = z
  .object({
    links: z
      .array(z.object({ network: z.enum(SOCIAL_NETWORKS), value: z.string().max(SOCIAL_INPUT_MAX) }).strict())
      .max(SOCIAL_NETWORKS.length)
      .refine((links) => new Set(links.map((link) => link.network)).size === links.length, "duplicate network"),
  })
  .strict();
export type ProSocialInput = z.infer<typeof proSocialSchema>;

/** The shop's social links as its owner sees them. */
export interface ProSocialView {
  links: { network: SocialNetwork; handle: string; href: string }[];
  /** Hidden by a moderator: the storefront shows none of them until restored. */
  hidden: { reason: string; at: string } | null;
}
export type ProSocialResponse = { social: ProSocialView };

/** A shop's social links in the back office: GET their state, POST a moderator's hiding or restoration (reason required). */
export const PRO_SOCIAL_ADMIN_API = (proId: string) => `/api/admin/pros/${proId}/social`;
export const shopSocialActionSchema = z.object({ action: z.enum(["hide", "restore"]), reason: z.string().trim().min(3).max(500) }).strict();

/** 422 `social_link_invalid` details. */
export interface SocialLinkIssueDetails {
  network: SocialNetwork;
  problem: SocialLinkIssue;
}

/** PUT /api/pro/me/holiday (audit L4-02): the holiday rental agency's settings, replaced whole. */
export const proHolidaySchema = holidayAgencySchema;
export type ProHolidayInput = HolidayAgency;
export type ProHolidayResponse = { holiday: HolidayAgency };

/** PUT /api/pro/me/carrier (transporteurs/spec.md §3): a carrier's settings and price list, replaced whole. */
export const proCarrierSchema = carrierSchema;
export type ProCarrierInput = CarrierSettings;
/** `carrierUpdatedAt`: when the price list last changed (shown as « grille mise à jour le »). */
export type ProCarrierResponse = { carrier: CarrierSettings; carrierUpdatedAt: string | null };

/** PUT /api/pro/me/rental (rental pack §5): the car rental agency's settings, replaced whole. */
export const proRentalSchema = rentalAgencySchema;
export type ProRentalInput = RentalAgency;
export type ProRentalResponse = { rental: RentalAgency };

/**
 * POST /api/pro/me/rental/check (decision 5): sends the licence decision, a KYBC piece signed with
 * `use: "agrement"` and completed, for the check against the reference in the settings.
 */
export const rentalCheckSubmitSchema = z.object({ uploadId: uploadIdSchema }).strict();
export type RentalCheckSubmitInput = z.infer<typeof rentalCheckSubmitSchema>;

/** The licence check as the agency sees it. */
export interface RentalCheckView {
  status: RentalCheckStatus;
  /** ISO. */
  submittedAt: string;
  /** ISO, once decided (by the AI check or a moderator). */
  checkedAt: string | null;
  method: "ai" | "staff" | null;
  /** The moderator's reason for a refusal. */
  reason: string | null;
}
export type RentalCheckResponse = { rentalCheck: RentalCheckView };

export const kybcSignSchema = z
  .object({
    declaredSize: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
    declaredType: z.enum(KYBC_DECLARED_TYPES),
    /** "agrement": a car rental agency's licence decision (a publishing shop), else a piece of a Pro application. */
    use: z.enum(["application", "agrement"]).optional(),
  })
  .strict();
export type KybcSignInput = z.infer<typeof kybcSignSchema>;

export interface KybcSignResponse {
  uploadId: string;
  url: string;
  method: "PUT";
  headers: { "Content-Type": KybcDeclaredType };
  /** ISO 8601. */
  expiresAt: string;
}

/** Reasons a piece is refused: wrong bytes, over 10 MiB, a PDF with active content, or nothing received in time. */
export const KYBC_REJECT_REASONS = ["too_large", "bad_type", "active_content", "expired"] as const;
export type KybcRejectReason = (typeof KYBC_REJECT_REASONS)[number];

export type KybcCompleteResponse = { status: "ready"; uploadId: string } | { status: "rejected"; uploadId: string; reason: KybcRejectReason };

/** GET /api/pro/me: the signed-in account's shop (or application) and what it may do next. */
export interface ProMeResponse {
  signupOpen: boolean;
  salesOpen: boolean;
  /** The carriers space is open (`carriersEnabled`): the carrier activity may be chosen. */
  carriersOpen: boolean;
  /** How an unverified number gets verified: by WhatsApp before applying, or by a moderator's call during the review ("call": the form asks the number). */
  phoneVerification: "whatsapp" | "call";
  /**
   * The launch offer a shop validated now receives (owner, 2026-11-05): Essentiel free for `months`
   * from its validation, `seatsLeft` of the first validations (null: counter not read); null when
   * none is open, no seat is left, or the shop is already validated.
   */
  launchOffer: { noticeDays: number; months: number; seatsLeft: number | null } | null;
  eligibility: { emailVerified: boolean; phoneVerified: boolean; accountActive: boolean };
  shop: ProSelfView | null;
}

export interface ProSelfView {
  proId: string;
  name: string;
  slug: string;
  description: string;
  regionCode: string;
  citySlug: string;
  legalForm: string;
  /** "" for a company registered in the EU (no ICE). */
  ice: string;
  /** "MA", or the EU country an `entreprise_ue` is registered in. */
  legalCountry: string;
  lifecycle: string;
  plan: string;
  planSource: string;
  kybcStatus: string;
  rejectReason: string | null;
  /** Validation withdrawn by an admin (P2-10): the statement sent to the Pro and when (ISO). */
  withdrawReason: string | null;
  withdrawnAt: string | null;
  /** ISO. */
  submittedAt: string | null;
  quotas: { activeListings: number | null; listingsPerDay: number | null; photosPerListing: number };
  activeListings: number;
  /** Launch offer in force for this shop (design D3); `endsAt` ISO (its own end) or null while none is set. */
  launchOffer: { endsAt: string | null; noticeDays: number } | null;
  /** Public storefront path segment `{slug}-{proId}`, when the storefront is shown. */
  storefront: string | null;
  sector: ProSector;
  /** The agency's fee schedule ("" when none or not an agency). */
  feeSchedule: string;
  /** Sections of the storefront (catalogue §5), in display order. */
  sections: ShopSection[];
  /** Car rental agency settings, null until saved (publishing a rental needs the licence reference). */
  rental: RentalAgency | null;
  /** Holiday rental agency settings, null until saved (audit L4-02). */
  holiday: HolidayAgency | null;
  /** Europe–Morocco carrier settings, null until saved; when its price list last changed. */
  carrier: CarrierSettings | null;
  carrierUpdatedAt: string | null;
  /** Check of the licence decision, null until a document is sent (or after the reference changed). */
  rentalCheck: RentalCheckView | null;
  /** Social links shown on the storefront. */
  social: ProSocialView;
  /** The shop card shown on the storefront (PUT /api/pro/me). */
  card: ProShopCard;
}

/**
 * PUT /api/pro/me (UX audit of the Pro shops, lot 1): the shop card, replaced whole. The name
 * stays the verified one (a moderator changes it); the city moves the shop's region with it.
 * `website` "" removes it; `hours` null removes the schedule.
 */
export const proShopCardSchema = z
  .object({
    description: z.string().trim().max(PRO_DESCRIPTION_MAX),
    descriptionAr: z.string().trim().max(PRO_DESCRIPTION_MAX),
    citySlug: citySlugSchema,
    address: z.string().trim().max(PRO_ADDRESS_MAX),
    hours: openingHoursSchema.nullable(),
    showPhone: z.boolean(),
    whatsapp: z.boolean(),
    website: z.union([z.literal(""), z.url({ protocol: /^https$/, hostname: z.regexes.domain }).max(PRO_WEBSITE_MAX)]),
    bannerKey: z.enum(BANNER_KEYS),
  })
  .strict();
export type ProShopCardInput = z.infer<typeof proShopCardSchema>;

/** The shop card as its owner edits it; `phoneVerified` says whether a number can be shown at all. */
export interface ProShopCard {
  description: string;
  descriptionAr: string;
  citySlug: string;
  address: string;
  hours: OpeningHours | null;
  showPhone: boolean;
  whatsapp: boolean;
  website: string;
  bannerKey: BannerKey;
  /** URL of the shop's logo (512 px WebP), null while none (the emblem stands in). */
  logo: string | null;
  phoneVerified: boolean;
}
export type ProShopCardResponse = { card: ProShopCard };

/** The logo's upper bound as sent (UX audit lot 3): re-encoded to a few dozen KB. */
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ProLogoResponse = { logo: string | null };

// Shop counters (UX audit of the Pro shops, lot 1; src/lib/stats): the view beacon of the cached
// listing and storefront pages, and the Pro space's dashboard.

/** `t`: the signature the page rendered (viewToken); a beacon without a valid one is not counted. */
export const statsViewSchema = z.object({ scope: z.enum(["shop", "listing"]), id: z.string().max(64), t: z.string().max(64).optional() }).strict();
export type StatsViewInput = z.infer<typeof statsViewSchema>;
/** POST /api/stats/hit: the page shown, and on a page load's first view its referrer and query (UTM). */
export const statsHitSchema = z.object({ p: z.string().max(512), r: z.string().max(1024).optional(), q: z.string().max(1024).optional() }).strict();

export interface ShopStatsTotals {
  /** Storefront views (one per visitor and day). */
  storefrontViews: number;
  /** Views of the shop's listings. */
  listingViews: number;
  /** Conversations started (storefront and listings). */
  contacts: number;
  /** Numbers and WhatsApp revealed. */
  reveals: number;
}

export interface ShopStatsListing {
  id: string;
  /** null: the listing is no longer readable (deleted or purged). */
  title: string | null;
  slugId: string | null;
  views: number;
  contacts: number;
}

/** GET /api/pro/me/stats. */
export interface ShopStatsResponse {
  last7: ShopStatsTotals;
  last30: ShopStatsTotals;
  /** The 30 days' most viewed listings (at most 5). */
  topListings: ShopStatsListing[];
  /** Last day counted (UTC, YYYY-MM-DD): the counters are written each night. */
  through: string;
}
