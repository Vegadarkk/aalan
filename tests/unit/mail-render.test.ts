import { beforeAll, describe, expect, it } from "vitest";
import { BRAND, type Locale } from "@/config/site";
import { resetServerEnv } from "@/lib/env";
import { renderMail, TEMPLATE_IDS, isTemplateMail } from "@/lib/mail/render";
import { escapeHtml, formatDate } from "@/lib/mail/templates/layout";
import { parseAddress } from "@/lib/mail/transports/brevo";
import type { TemplateData, TemplateId, TemplateMail } from "@/lib/mail/types";

const SITE = "https://staging.joutiya.ma";
const ACTION = "https://staging.joutiya.ma/fr/action?mode=verifyEmail&oobCode=abc-123";
const ADDRESS = "6 rue d'Armaillé, 75017 Paris";

/** The opening list's e-mails (door layout, its own tests below): no name, the site's static images. */
const DOOR_TEMPLATES: ReadonlySet<TemplateId> = new Set(["newsletterConfirm", "newsletterCampaign"]);
const PLACES = { seats: 1000, proSeats: 100, credits: 30, creditDays: 90, months: 6, until: "2027-03-13T00:00:00+00:00", requirePhone: true };

const DATA: { [T in TemplateId]: TemplateData[T] } = {
  verifyEmail: { displayName: "Nadia", actionUrl: ACTION },
  resetPassword: { displayName: "Nadia", actionUrl: ACTION },
  signupExisting: { displayName: "Nadia", loginUrl: `${SITE}/fr/connexion`, resetUrl: `${SITE}/fr/mot-de-passe-oublie` },
  signupClosed: { displayName: "Nadia", closedAt: "2026-11-03T22:30:00.000Z", reusableFrom: "2027-11-03T22:30:00.000Z" },
  emailChangeConfirm: { displayName: "Nadia", actionUrl: ACTION, expiresAt: "2026-11-05T09:30:00.000Z" },
  emailChanged: { displayName: "Nadia", newEmail: "n•••••@gmail.com", at: "2026-11-04T09:30:00.000Z" },
  passwordChanged: { displayName: "Nadia", at: "2026-10-16T09:30:00.000Z" },
  staffInvite: { displayName: "Nadia", actionUrl: ACTION, role: "moderator" },
  phoneVerified: { displayName: "Nadia", phone: "+212 6 00 00 00 00" },
  phoneRemoved: { displayName: "Nadia", phone: "+212 6 00 00 00 00" },
  accountClosed: { displayName: "Nadia", closedAt: "2026-10-20T09:30:00.000Z", purgeAt: "2027-10-20T09:30:00.000Z" },
  cguChanged: { displayName: "Nadia", version: "1.1", effective: "2026-12-01" },
  listingPublished: { displayName: "Nadia", title: "Vélo de ville", url: `${SITE}/fr/annonce/velo-de-ville-casablanca-abcd2345`, expiresAt: "2026-12-15T09:30:00.000Z" },
  listingPendingReview: {
    displayName: "Nadia",
    title: "Vélo de ville",
    listingId: "abcd2345",
    statement: { measure: "hold", facts: ["new_account", "dup_text"], ground: "CGU §7", automated: true, redress: "dsa@joutiya.ma" },
  },
  listingRejected: {
    displayName: "Nadia",
    title: "Vélo de ville",
    listingId: "abcd2345",
    statement: { measure: "reject", facts: ["prohibited_kw"], ground: "CGU §7.2", automated: true, redress: "dsa@joutiya.ma" },
  },
  listingApproved: { displayName: "Nadia", title: "Vélo de ville", url: `${SITE}/fr/annonce/velo-de-ville-casablanca-abcd2345`, expiresAt: "2026-12-15T09:30:00.000Z" },
  listingChangesApproved: { displayName: "Nadia", title: "Vélo de ville", status: "paused", url: `${SITE}/fr/mes-annonces?onglet=active`, until: "2026-12-15T09:30:00.000Z" },
  listingExpiringSoon: { displayName: "Nadia", title: "Vélo de ville", url: `${SITE}/fr/annonce/velo-de-ville-casablanca-abcd2345`, expiresAt: "2026-12-15T09:30:00.000Z" },
  listingExpired: { displayName: "Nadia", title: "Vélo de ville", purgeAt: "2027-12-15T09:30:00.000Z" },
  reportReceived: { displayName: "Nadia", reportId: "AbCdEf0123456789wxyz", targetType: "listing", reasonId: "scam", slaHours: 24, receivedAt: "2026-10-16T09:30:00.000Z", urgent: false },
  decisionNotice: {
    displayName: "Nadia",
    decisionId: "DeCiSiOn0123456789ab",
    templateId: "listing.remove.scam",
    action: "remove",
    targetType: "listing",
    title: "Vélo de ville",
    details: "Demande d'acompte par Wafacash.",
    durationDays: null,
    until: null,
    source: "notice",
    automated: { detection: false, decision: false },
    appealToken: "djEuRGVDaVNpT24wMTIzNDU2Nzg5YWIuYWZmZWN0ZWQuLS4xODAwMDAwMDAw.c2lnbmF0dXJlLW9mLWZvcnR5LXRocmVlLWNoYXJhY3RlcnMtYWE", // gitleaks:allow (fake fixture)
    appealDeadline: "2027-04-16T09:30:00.000Z",
  },
  reportOutcome: {
    displayName: "Nadia",
    reportId: "AbCdEf0123456789wxyz",
    reportedAt: "2026-10-16T09:30:00.000Z",
    targetType: "listing",
    outcome: "actioned",
    action: "remove",
    automated: { detection: false, decision: false },
    decisionId: "DeCiSiOn0123456789ab",
    appealToken: "djEuRGVDaVNpT24wMTIzNDU2Nzg5YWIucmVwb3J0ZXIuQWJDZEVmMDEyMzQ1Njc4OXd4eXouMTgwMDAwMDAwMA.c2lnbmF0dXJlLW9mLWZvcnR5LXRocmVlLWNoYXJhY3RlcnMtYWE", // gitleaks:allow (fake fixture)
    appealDeadline: "2027-04-16T09:30:00.000Z",
  },
  contentRestored: { displayName: "Nadia", targetType: "listing", title: "Vélo de ville", via: "report", decisionId: "DeCiSiOn0123456789ab" },
  appealReceived: { displayName: "Nadia", decisionId: "DeCiSiOn0123456789ab", receivedAt: "2026-10-16T09:30:00.000Z", slaDays: 14 },
  appealOutcome: {
    displayName: "Nadia",
    decisionId: "DeCiSiOn0123456789ab",
    outcome: "reversed",
    by: "affected",
    note: "Les photos montrent un objet conforme.",
    reviewedAt: "2026-10-20T09:30:00.000Z",
  },
  reporterWarning: { displayName: "Nadia", kind: "warning", count: 3, windowDays: 30, until: null },
  savedSearchAlert: {
    displayName: "Nadia",
    searches: [
      {
        name: "Vélos à Casablanca",
        url: `${SITE}/fr/recherche?sous-categorie=velos&ville=casablanca`,
        total: 7,
        listings: [{ title: "Vélo de ville", url: `${SITE}/fr/annonce/velo-de-ville-casablanca-abcd2345`, price: 1500, isDonation: false, citySlug: "casablanca" }],
      },
    ],
    unsubscribeToken: "djEudWlkLio.c2lnbmF0dXJlLW9mLWZvcnR5LXRocmVlLWNoYXJhY3RlcnMtYWE", // gitleaks:allow (fake fixture)
  },
  proApplicationReceived: { displayName: "Nadia", shopName: "Atlas Vélos" },
  proApproved: { displayName: "Nadia", shopName: "Atlas Vélos", launchOffer: true, noticeDays: 30 },
  launchOfferNotice: { displayName: "Nadia", shopName: "Atlas Vélos", plan: "essentiel", kind: "ending", endsAt: "2027-03-01T00:00:00.000Z", freeListings: 0, paused: 0 },
  launchPlaceGranted: { displayName: "Nadia", credits: 30, expiresAt: "2027-03-12T10:00:00.000Z" },
  newsletterConfirm: { confirmUrl: `${SITE}/fr#confirmer=abc.def`, expiresAt: "2026-11-14T09:30:00.000Z", opensAt: "2026-12-12T10:00:00.000Z" },
  newsletterCampaign: { campaign: "places", opensAt: "2026-12-12T10:00:00.000Z", unsubscribeToken: "fixture-token", places: PLACES },
  passNotice: { displayName: "Nadia", shopName: "Atlas Vélos", kind: "ended", endsAt: "2027-03-01T00:00:00.000Z", freeListings: 0, paused: 2 },
  withdrawalReceipt: {
    displayName: "Nadia",
    receipt: "R-20270301-AB12CD",
    requestedAt: "2027-03-01T10:00:00.000Z",
    packCredits: 110,
    removedCredits: 90,
    refundMinor: 8_200,
    currency: "MAD",
    refundBy: "2027-03-15T10:00:00.000Z",
  },
  sellerPaymentNotice: { displayName: "Nadia", shopName: "Atlas Vélos", kind: "changed", host: "pay.example-bank.ma", activeFrom: "2026-11-02T10:00:00.000Z" },
  socialLinksNotice: { displayName: "Nadia", shopName: "Atlas Vélos", kind: "hidden", reason: "Le lien Instagram mène au compte d'un autre vendeur." },
  proRejected: { displayName: "Nadia", shopName: "Atlas Vélos", reason: "L'ICE ne correspond pas au registre du commerce.", contact: "dsa@aalan.ma" },
  proValidationWithdrawn: { displayName: "Nadia", shopName: "Atlas Vélos", reason: "Le registre du commerce indique une radiation de la société.", contact: "dsa@aalan.ma" },
  newMessages: { displayName: "Nadia", count: 4, conversations: [{ listingTitle: "Vélo de ville", counterpartName: "Karim" }] },
  appointmentReminder: {
    displayName: "Nadia",
    counterpartName: "Karim",
    listingTitle: "Dacia Logan 2019",
    kind: "test_drive",
    startsAt: "2026-11-05T13:30:00.000Z",
    minutes: 30,
    place: "Parking du Morocco Mall",
    cid: "AbCdEfGhIjKlMnOpQrStUv",
  },
  reviewReceived: { displayName: "Nadia", authorName: "Karim", rating: 4, listingTitle: "Lampe en laiton" },
  reviewPublished: { displayName: "Nadia", sellerName: "Karim", sellerPublicId: "u_AbCdEfGhIj" },
};

/** Every URL a template receives must appear in both bodies. */
function urlsOf(data: Record<string, unknown>): string[] {
  return Object.values(data).filter((value): value is string => typeof value === "string" && value.startsWith("https://"));
}

function mail<T extends TemplateId>(template: T, locale: Locale, data: TemplateData[T] = DATA[template]): TemplateMail<T> {
  return { template, locale, to: "nadia@example.com", data };
}

beforeAll(() => {
  process.env.APP_ENV = "dev";
  process.env.SITE_URL = SITE;
  process.env.MAIL_FROM = "Aalan <no-reply@notif.joutiya.ma>";
  resetServerEnv();
});

describe("renderMail", () => {
  it("sellerPaymentNotice names the listing of its own link and leads to Mes annonces (catalogue §6)", () => {
    const data = { ...DATA.sellerPaymentNotice, listingTitle: "Miel de thym 1 kg" };
    for (const locale of ["fr", "ar"] as const) {
      const rendered = renderMail(mail("sellerPaymentNotice", locale, data));
      expect(rendered.text).toContain("Miel de thym 1 kg");
      expect(rendered.text).toContain("pay.example-bank.ma");
      expect(rendered.text).toContain("/mes-annonces");
      expect(rendered.text).not.toContain("undefined");
    }
    expect(renderMail(mail("sellerPaymentNotice", "fr", data)).subject).toBe("Nouveau lien de paiement pour une annonce");
    const removed = renderMail(mail("sellerPaymentNotice", "fr", { displayName: "Nadia", shopName: "Atlas Vélos", kind: "removed", listingTitle: "Miel de thym 1 kg" }));
    expect(removed.subject).toBe("Lien de paiement retiré d'une annonce");
  });

  for (const template of TEMPLATE_IDS) {
    for (const locale of ["fr", "ar", "rif"] as const) {
      it(`${template} / ${locale}: subject, address, links, no undefined`, () => {
        const rendered = renderMail(mail(template, locale));
        expect(rendered.subject.length).toBeGreaterThan(5);
        expect(rendered.from).toBe("Aalan <no-reply@notif.joutiya.ma>");
        expect(rendered.to).toBe("nadia@example.com");
        expect(rendered.tags).toEqual({ template, env: "dev" });
        expect(rendered.meta?.template).toBe(template);
        for (const body of [rendered.html, rendered.text]) {
          expect(body).toContain(ADDRESS);
          expect(body).toContain("Adark Prime");
          expect(body).toContain(SITE);
          // The opening list knows no name (owner, 2026-11-12): only an address.
          if (!DOOR_TEMPLATES.has(template)) expect(body).toContain("Nadia");
          expect(body).not.toMatch(/undefined|\[object Object\]|NaN/);
        }
        // Raw URL in the text version, attribute-escaped ("&amp;") in the HTML.
        for (const url of urlsOf(DATA[template] as Record<string, unknown>)) {
          expect(rendered.text).toContain(url);
          expect(rendered.html).toContain(`href="${escapeHtml(url)}"`);
          expect(rendered.html).toContain(`>${escapeHtml(url)}</a>`);
        }
        // Every mail carries exactly one primary button whose href is repeated as raw text.
        expect(rendered.html.match(/<a href=/g)?.length).toBeGreaterThanOrEqual(2);
        expect(rendered.html).not.toMatch(/<script|<style/);
        expect(rendered.html).not.toContain("http://");
        if (DOOR_TEMPLATES.has(template)) return;
        expect(rendered.html).toContain("max-width:560px");
        // One image only: the static header logo, same URL for everyone (no tracking), alt "Aalan".
        expect(rendered.html.match(/<img /g)).toHaveLength(1);
        expect(rendered.html).toContain(`<img src="${SITE}/mail/aalan-logo.png" width="160" height="86" alt="Aalan"`);
        expect(rendered.html).not.toContain("http://");
        if (locale === "ar") {
          expect(rendered.html).toContain('<html lang="ar" dir="rtl">');
          // The brand in Arabic script (Z1-17): the Latin wordmark of the header is the only "Aalan".
          expect(rendered.text).toContain(BRAND.arabic);
          expect(rendered.text).not.toContain("Aalan");
          expect(rendered.html.match(/Aalan/g)).toHaveLength(1);
          expect(rendered.text).toMatch(/[؀-ۿ]/);
        } else {
          expect(rendered.html).toContain('<html lang="fr" dir="ltr">');
          // Statement mails carry a Reply-To (dsa@): their footer invites the reply instead.
          expect(rendered.text).toContain(rendered.replyTo ? "Votre réponse à cet e-mail parvient à notre équipe." : "E-mail automatique, merci de ne pas répondre.");
        }
      });
    }
  }

  it("signupClosed: closure day and release day in Casablanca time, a way to reopen, no sign-in link (Z1-11)", () => {
    // Morocco's day: 23:30 UTC was 00:30 the next day before 20 September 2026 (UTC+1), the same day since (UTC).
    const data = { displayName: "Nadia", closedAt: "2026-09-10T23:30:00.000Z", reusableFrom: "2027-09-10T23:30:00.000Z" };
    const fr = renderMail(mail("signupClosed", "fr", data));
    expect(fr.subject).toBe("Inscription impossible : votre compte Aalan est fermé");
    expect(fr.text).toContain("fermé le 11 septembre 2026");
    expect(fr.text).toContain("à partir du 10 septembre 2027");
    expect(fr.text).toContain("Pour rouvrir votre compte plutôt que d'attendre, écrivez-nous à ");
    expect(fr.text).toContain(`${SITE}/fr/aide/contact`);
    expect(fr.text).not.toMatch(/connexion|mot-de-passe-oublie/);
    const ar = renderMail(mail("signupClosed", "ar", data));
    expect(ar.text).toContain("لإعادة فتح حسابك");
    expect(ar.text).toContain(`${SITE}/ar/aide/contact`);
    expect(renderMail(mail("signupClosed", "rif", data)).text).toContain(`${SITE}/rif/aide/contact`);
  });

  it("ends security mails with the not-you sentence in both languages", () => {
    for (const template of ["verifyEmail", "resetPassword", "signupExisting", "signupClosed"] as const) {
      expect(renderMail(mail(template, "fr")).text).toContain("Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.");
      expect(renderMail(mail(template, "ar")).text).toContain("إذا لم تكن أنت من قام بهذا الطلب");
    }
    expect(renderMail(mail("passwordChanged", "fr")).text).toContain("Si vous n'êtes pas à l'origine de ce changement");
  });

  it("greets without a name the mails that may reach an unproven address", () => {
    for (const template of ["verifyEmail", "resetPassword", "signupExisting", "signupClosed"] as const) {
      const fr = renderMail(mail(template, "fr", { ...DATA[template], displayName: null }));
      expect(fr.text, template).toContain("Bonjour,");
      expect(fr.html, template).not.toContain("Nadia");
      expect(renderMail(mail(template, "ar", { ...DATA[template], displayName: null })).text, template).toContain("مرحبًا،");
    }
  });

  it("escapes interpolated values", () => {
    const rendered = renderMail(mail("verifyEmail", "fr", { displayName: '<script>alert("x")</script> & Co', actionUrl: `${ACTION}&x=<y>` }));
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; Co");
    expect(rendered.html).toContain("oobCode=abc-123&amp;x=&lt;y&gt;");
    expect(rendered.html).not.toContain("<y>");
    // The text version keeps the raw value.
    expect(rendered.text).toContain('<script>alert("x")</script> & Co');
    const phone = renderMail(mail("phoneVerified", "ar", { displayName: "Nadia", phone: "<b>0600</b>" }));
    expect(phone.html).not.toContain("<b>");
  });

  it("formats the password-change date for the recipient and tolerates free text", () => {
    const fr = renderMail(mail("passwordChanged", "fr"));
    expect(fr.text).toContain("16 octobre 2026");
    expect(fr.text).not.toContain("2026-10-16T09:30");
    // The time zone is named (audit Z1-05).
    expect(fr.text).toContain("(heure du Maroc)");
    expect(renderMail(mail("passwordChanged", "ar")).text).toContain("(بتوقيت المغرب)");
    expect(fr.html).toContain(`${SITE}/fr/mot-de-passe-oublie`);
    const rif = renderMail(mail("passwordChanged", "rif"));
    expect(rif.html).toContain(`${SITE}/rif/mot-de-passe-oublie`);
    expect(formatDate("hier", "fr")).toBe("hier");
  });

  it("names the role in the staff invitation", () => {
    expect(renderMail(mail("staffInvite", "fr", { ...DATA.staffInvite, role: "admin" })).text).toContain("administrateur");
    expect(renderMail(mail("staffInvite", "ar", { ...DATA.staffInvite, role: "moderator" })).text).toContain("مشرف");
  });

  it("states until when the staff invitation link works, without tool names (audit zone 7 P3-5)", () => {
    const fr = renderMail(mail("staffInvite", "fr", { ...DATA.staffInvite, expiresAt: "2026-11-04T10:30:00.000Z" })).text;
    expect(fr).toContain("Ce lien est valable une heure, jusqu'au 4 novembre 2026");
    expect(fr).not.toContain("Cloudflare");
    expect(renderMail(mail("staffInvite", "ar", { ...DATA.staffInvite, expiresAt: "2026-11-04T10:30:00.000Z" })).text).toContain("صالح لمدة ساعة واحدة");
    // Jobs queued before the expiry was set: no line rather than a wrong date.
    expect(renderMail(mail("staffInvite", "fr", DATA.staffInvite)).text).not.toContain("valable une heure");
  });
});

describe("helpers", () => {
  it("escapeHtml covers the four characters that matter with double-quoted attributes", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;'&amp;'&lt;/a&gt;");
  });

  it("parseAddress splits a display name", () => {
    expect(parseAddress("Aalan <no-reply@notif.joutiya.ma>")).toEqual({ name: "Aalan", email: "no-reply@notif.joutiya.ma" });
    expect(parseAddress('"Aalan Maroc" <no-reply@notif.joutiya.ma>')).toEqual({ name: "Aalan Maroc", email: "no-reply@notif.joutiya.ma" });
    expect(parseAddress("no-reply@notif.joutiya.ma")).toEqual({ email: "no-reply@notif.joutiya.ma" });
  });

  it("isTemplateMail rejects malformed queue payloads", () => {
    expect(isTemplateMail(mail("verifyEmail", "fr"))).toBe(true);
    expect(isTemplateMail({ ...mail("verifyEmail", "fr"), template: "evil" })).toBe(false);
    expect(isTemplateMail({ ...mail("verifyEmail", "fr"), locale: "en" })).toBe(false);
    expect(isTemplateMail({ ...mail("verifyEmail", "fr"), to: "nobody" })).toBe(false);
    expect(isTemplateMail(null)).toBe(false);
  });
});

describe("newsletterConfirm (opening list)", () => {
  beforeAll(() => resetServerEnv());

  it("names the opening, links the signed confirmation twice and loads only the site's static images", () => {
    const rendered = renderMail({
      template: "newsletterConfirm",
      locale: "fr",
      to: "nadia@example.com",
      data: { confirmUrl: `${SITE}/fr#confirmer=abc.def`, expiresAt: "2026-11-14T09:30:00.000Z", opensAt: "2026-12-12T10:00:00.000Z" },
    });
    expect(rendered.subject).toBe("Confirmez votre inscription à Aalan");
    expect(rendered.text).toContain("12 décembre 2026 à 10:00 (heure du Maroc)");
    // The button and the raw link under it (href twice, the text once).
    expect(rendered.html.match(/fr#confirmer=abc\.def/g)).toHaveLength(3);
    const images = [...rendered.html.matchAll(/<img src="([^"]+)"/g)].map((match) => match[1]);
    expect(images).toEqual([`${SITE}/mail/aalan-logo-dark.png`, `${SITE}/mail/door-closed.png`]);
    expect(rendered.html).not.toMatch(/<img[^>]*alt=""/);
  });

  it("speaks of the launch e-mails without a date once the site is open", () => {
    const rendered = renderMail({
      template: "newsletterConfirm",
      locale: "ar",
      to: "nadia@example.com",
      data: { confirmUrl: `${SITE}/ar#confirmer=abc.def`, expiresAt: "2026-12-14T09:30:00.000Z", opensAt: null },
    });
    expect(rendered.text).toContain("لتصلك رسائل إطلاق أعلان");
    expect(rendered.html).toContain('<html lang="ar" dir="rtl">');
    // The brand in Arabic script (Z1-17): the logo image carries the Latin wordmark.
    expect(rendered.text).not.toContain("Aalan");
    expect(rendered.html).not.toContain("Aalan");
    expect(rendered.text).toContain("\u2068Adark Prime");
  });
});

describe("newsletterCampaign (opening list, J-7 / J-1 / J)", () => {
  beforeAll(() => resetServerEnv());
  const campaign = (locale: Locale, data: Partial<TemplateData["newsletterCampaign"]>) =>
    renderMail({
      template: "newsletterCampaign",
      locale,
      to: "nadia@example.com",
      data: { campaign: "teaser", opensAt: "2026-12-12T10:00:00.000Z", unsubscribeToken: "fixture-token", places: PLACES, ...data },
    });

  it("opens the door a little more with each e-mail and dates the opening in Morocco time", () => {
    const teaser = campaign("fr", { campaign: "teaser" });
    expect(teaser.subject).toBe("Le 12 décembre, Aalan ouvre ses portes");
    expect(teaser.text).toContain("samedi 12 décembre à 10:00 (heure du Maroc)");
    expect(teaser.html).toContain(`${SITE}/mail/door-closed.png`);
    // J-7: the button saves the opening hour (UTC) in a calendar, the countdown is the link under it.
    expect(teaser.html).toContain("https://calendar.google.com/calendar/render?action=TEMPLATE");
    expect(teaser.html).toContain("dates=20261212T100000Z%2F20261212T110000Z");
    expect(teaser.text).toContain(`Voir le compte à rebours : ${SITE}/fr`);
    expect(teaser.text).not.toContain("1 000");
    expect(campaign("fr", { campaign: "places" }).html).toContain(`${SITE}/mail/door-ajar.png`);
    const opening = campaign("fr", { campaign: "opening" });
    expect(opening.html).toContain(`${SITE}/mail/door-open.png`);
    expect(opening.text).toContain(`${SITE}/fr/deposer`);
    expect(opening.text).toContain("votre adresse sera effacée dans les 30 jours");
  });

  it("announces the launch places from the configuration, last day included", () => {
    const fr = campaign("fr", { campaign: "places" });
    expect(fr.subject).toBe("1\u202f000 places de lancement : inscrivez-vous dès aujourd'hui");
    expect(fr.text).toContain("30 crédits offerts, valables 90 jours");
    expect(fr.text).toContain("3. Demain, 10:00 : Publiez votre première annonce");
    expect(fr.html).toContain(`${SITE}/fr/inscription`);
    expect(fr.text).toContain("numéro de téléphone vérifié");
    expect(fr.text).toContain("Boutique : 6 mois d'offre Essentiel offerts");
    expect(fr.text).toContain("jusqu'au 12 mars 2027");
    const ar = campaign("ar", { campaign: "places" });
    expect(ar.subject).toBe("1000 مكان في الإطلاق: سجّل من اليوم");
    expect(ar.text).toContain("30 نقطة مجانية");
    expect(ar.text).not.toContain("Aalan");
    expect(ar.html).toContain('<html lang="ar" dir="rtl">');
    expect(() => campaign("fr", { campaign: "places", places: null })).toThrow();
  });

  it("leaves the places out of the opening e-mail when none is given", () => {
    const opening = campaign("fr", { campaign: "opening", places: null });
    expect(opening.text).not.toMatch(/places de lancement|crédits/);
    expect(opening.text).toContain("Déposer une annonce est gratuit");
  });

  it("carries the one-click unsubscribe: RFC 8058 headers to the API, footer link to the page with the token in the fragment", () => {
    const rif = campaign("rif", { campaign: "teaser" });
    expect(rif.headers).toEqual({ "List-Unsubscribe": `<${SITE}/api/newsletter/unsubscribe?t=fixture-token>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    expect(rif.html).toContain(`href="${SITE}/rif/liste-ouverture#desinscription=fixture-token"`);
    expect(rif.text).toContain("Se désinscrire en un clic");
    // Tarifit reads French, its links keep its locale.
    expect(rif.text).toContain(`${SITE}/rif`);
    expect(rif.html).toContain('<html lang="fr" dir="ltr">');
  });
});
