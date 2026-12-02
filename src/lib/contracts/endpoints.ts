import type { OwnerListBucket } from "./listings";

// API paths shared by the browser and the route handlers. No zod here: a public client island that
// only needs a path (the phone reveal, the session, a favorite's heart) must not pull the validation
// schemas into the page's JavaScript. auth.ts, listings.ts and search.ts re-export them.

/** Password length bounds, shown by the forms' error messages (auth.ts re-exports them). */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export const AUTH_API = {
  signup: "/api/auth/signup",
  login: "/api/auth/login",
  logout: "/api/auth/logout",
  /** Google Identity Services credential -> session (existing account or sign-up with consents). */
  google: "/api/auth/google",
  me: "/api/auth/me",
  resetRequest: "/api/auth/password/reset",
  resetConfirm: "/api/auth/password/confirm",
  passwordChange: "/api/auth/password/change",
  verifyResend: "/api/auth/verify/resend",
  action: "/api/auth/action",
  phoneStart: "/api/auth/phone/start",
  phoneStatus: "/api/auth/phone/status",
  profile: "/api/auth/profile",
  /** CGU acceptance after a change and the change notice (D11, CGU §22.1). */
  consents: "/api/auth/consents",
  staffLogin: "/api/admin/auth/login",
  staffLogout: "/api/admin/auth/logout",
} as const;

/** Account closure and personal data export (phase 5, D26). */
export const ACCOUNT_API = {
  /** POST { confirm: true } -> CloseAccountResponse (session cookies cleared); recent sign-in required (403 recent_auth_required). */
  close: "/api/account/close",
  /** GET with the X-CSRF-Token header -> the AccountExport JSON file (attachment, no-store). */
  export: "/api/account/export",
  /** GET -> StorefrontSettings; POST StorefrontInput -> StorefrontSettings (vitrine-avis §1). */
  storefront: "/api/account/storefront",
  /** PUT (the image itself as the body) -> AvatarResponse; DELETE -> AvatarResponse (audit §7). */
  avatar: "/api/account/avatar",
  /** GET -> NotificationSettings; POST NotificationSettingsInput -> NotificationSettings (audit B2). */
  notifications: "/api/account/notifications",
  /** GET -> TutorialSettings; POST TutorialSettingsInput -> TutorialSettings (guided tours). */
  tutorials: "/api/account/tutorials",
  /**
   * POST EmailChangeInput -> EmailChangeResponse (a confirmation link to the new address, Z1-10);
   * DELETE -> EmailChangeResponse (the pending change cancelled).
   */
  email: "/api/account/email",
} as const;

export const LISTING_API = {
  /** POST create a draft; GET is not served (use `mine`). */
  listings: "/api/listings",
  mine: (bucket: OwnerListBucket) => `/api/listings/mine?status=${bucket}`,
  /** GET (owner), PATCH, DELETE. */
  listing: (id: string) => `/api/listings/${id}`,
  publish: (id: string) => `/api/listings/${id}/publish`,
  pause: (id: string) => `/api/listings/${id}/pause`,
  resume: (id: string) => `/api/listings/${id}/resume`,
  sold: (id: string) => `/api/listings/${id}/sold`,
  renew: (id: string) => `/api/listings/${id}/renew`,
  duplicate: (id: string) => `/api/listings/${id}/duplicate`,
  /** POST, answer `Cache-Control: no-store`. */
  phone: (id: string) => `/api/listings/${id}/phone`,
  /** PUT a car rental's blocked periods (rental pack §3). */
  availability: (id: string) => `/api/listings/${id}/availability`,
  /** GET a car rental agency's fleet planning, PUT its changes (rental pack §3). */
  fleet: "/api/pro/fleet",
  /** PUT the declared stock alone (Pro catalogue). */
  stock: (id: string) => `/api/listings/${id}/stock`,
  /** PUT the storefront section of a Pro listing (catalogue §5). */
  section: (id: string) => `/api/listings/${id}/section`,
  paymentLink: (id: string) => `/api/listings/${id}/payment-link`,
  /** PUT a promotion, DELETE to end it (Pro catalogue). */
  promo: (id: string) => `/api/listings/${id}/promo`,
} as const;

// Phase 5 (design phase-5 §3, §4).
/** Longest message text (characters after trimming); messaging.ts re-exports it. */
export const MESSAGE_TEXT_MAX = 2000;

export const MESSAGING_API = {
  /** POST: first message about a listing (Turnstile). GET ?cursor=&archived=1 -> ConversationsPage. */
  conversations: "/api/conversations",
  /** GET -> ConversationResponse (one inbox row). */
  conversation: (cid: string) => `/api/conversations/${cid}`,
  /** POST a message. GET ?cursor= (older) or ?after= (newer) -> MessagesPage. */
  messages: (cid: string) => `/api/conversations/${cid}/messages`,
  /** POST: zero my unread count. */
  read: (cid: string) => `/api/conversations/${cid}/read`,
  /** POST { archived } | { hidden: true } | { blocked }. */
  state: (cid: string) => `/api/conversations/${cid}/state`,
  /** POST AppointmentAction -> 201 AppointmentResponse (contracts/appointments.ts). */
  appointment: (cid: string) => `/api/conversations/${cid}/appointment`,
  /** POST RentalRequestAction -> 201 RentalRequestResponse (contracts/rental-requests.ts). */
  rentalRequest: (cid: string) => `/api/conversations/${cid}/rental-request`,
  /** POST CarrierRequestAction -> 201 CarrierRequestResponse (contracts/carrier-requests.ts). */
  carrierRequest: (cid: string) => `/api/conversations/${cid}/carrier-request`,
  /** POST { text, turnstileToken }: first message to a shop from its storefront (UX audit lot 1). */
  shopConversation: (proId: string) => `/api/shops/${encodeURIComponent(proId)}/conversations`,
  /** POST { turnstileToken? } -> PhoneRevealResponse: the shop's verified number. */
  shopPhone: (proId: string) => `/api/shops/${encodeURIComponent(proId)}/phone`,
  /** GET { total, streams } (Valkey). */
  unread: "/api/messages/unread",
  /** GET text/event-stream of MessagingEvent (session cookie; one per tab, D2). */
  stream: "/api/messages/stream",
} as const;

/** Live streams an account may keep open at once (one per tab, D2): the next tab is refused (429)
 *  and waits for a free slot (live.ts). */
export const LIVE_STREAMS_PER_ACCOUNT = 5;

/** Explanation of a notice, in characters after trimming (reports.ts re-exports them). */
export const REPORT_EXPLANATION_MIN = 10;
export const REPORT_EXPLANATION_MAX = 2000;

export const REPORT_API = {
  /** POST the notice form -> 201 (new) or 200 (duplicate) CreateReportResponse. */
  reports: "/api/reports",
} as const;

/** Text of an appeal, in characters after trimming (appeals.ts re-exports them). */
export const APPEAL_TEXT_MIN = 10;
export const APPEAL_TEXT_MAX = 2000;

export const APPEAL_API = {
  /** GET -> MyDecisionsResponse (signed in, suspended included); POST { decisionId, text } -> 201. */
  appeals: "/api/appeals",
  /** GET ?token= -> { decision }; POST { token, text } -> 201 (the signed link of the e-mail). */
  link: "/api/appeals/link",
} as const;

/** Assistant Aalan (assistant.ts re-exports them): question, earlier turns, how many turns. */
export const ASSISTANT_QUESTION_MAX = 500;
export const ASSISTANT_TURN_MAX = 900;
export const ASSISTANT_HISTORY_MAX = 4;

export const ASSISTANT_API = {
  /** POST AssistantRequest -> AssistantResponse (`ai`, or `search` when the AI is unavailable). */
  assistant: "/api/assistant",
} as const;

export const SEARCH_API = {
  /** GET ?<search params> -> SearchApiResponse. Over the limits: 403 turnstile_required, then 429. */
  search: "/api/search",
  /** GET -> { ids: string[] } (hearts state; Valkey cache over the subcollection). */
  favoriteIds: "/api/favorites/ids",
  /** GET ?cursor= -> FavoritesPage. */
  favorites: "/api/favorites",
  /** PUT -> 201/200 { favorite } ; DELETE -> 204. */
  favorite: (listingId: string) => `/api/favorites/${listingId}`,
  /** GET -> { searches: SavedSearchView[] } ; POST SavedSearchCreate -> 201 { search }. */
  savedSearches: "/api/saved-searches",
  /** PATCH SavedSearchPatch -> { search } ; DELETE -> 204. */
  savedSearch: (id: string) => `/api/saved-searches/${id}`,
  /** POST { token } (and RFC 8058 one-click POST with ?t=) -> 204. No session, no CSRF: the token authenticates. */
  unsubscribe: "/api/alerts/unsubscribe",
  /** POST { token } -> 204 + __Host-tsv pass (page challenge of /anti-robot). */
  challengePass: "/api/challenge/pass",
} as const;

/** « Payer chez le vendeur » (phase 7): owner settings, the public button, the back office (seller-payment.ts re-exports it). */
export const SELLER_PAYMENT_API = {
  me: "/api/pro/me/payment",
  /** POST { listingId? } -> OpenPaymentResponse; 404 payment_unavailable. */
  open: (proId: string) => `/api/shops/${encodeURIComponent(proId)}/payment`,
  admin: "/api/admin/seller-payments",
  adminReview: "/api/admin/seller-payments/review",
  adminShop: (proId: string) => `/api/admin/pros/${encodeURIComponent(proId)}/payment`,
} as const;

/** View beacon of the cached listing and storefront pages (shop counters, src/lib/stats). */
export const STATS_API = {
  view: "/api/stats/view",
  /** The site's audience beacon (src/lib/audience): one page view, no cookie. */
  hit: "/api/stats/hit",
} as const;

/** The opening list (newsletter of the launch, owner 2026-11-12): sign-up with double opt-in. */
export const NEWSLETTER_API = {
  subscribe: "/api/newsletter/subscribe",
  confirm: "/api/newsletter/confirm",
  /** RFC 8058 one-click (`?t=`) and the door page's button (`{ token }`). */
  unsubscribe: "/api/newsletter/unsubscribe",
} as const;
