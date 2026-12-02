import { createHmac, randomBytes } from "node:crypto";
import { expect, test as base, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { firebase, ownClientIp, waitForMail } from "../e2e/helpers";
import { stubGoogleScript } from "../e2e/gsi-stub";
import { PREVIEW_COOKIE, previewPass } from "@/lib/launch/preview";
import { LAUNCH } from "./playwright.config";

// The test's own API calls (dev mailbox, signed webhook, seeding) carry the team pass: the dev
// mailbox is not an open route while the site is closed. Browser pages never get it.
const test = base.extend<{ request: APIRequestContext }>({
  request: async ({ playwright, baseURL }, provide) => {
    const context = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { cookie: `${PREVIEW_COOKIE}=${previewPass(LAUNCH.secret)}` } });
    await provide(context);
    await context.dispose();
  },
});

// The invited journeys of aalan.ma before the opening (owner, 2 Dec 2026: "un user standard ou pro
// [doit pouvoir] créer son compte et vérifier son numéro sans blocage et [avoir] toutes les cartes
// en main pour créer sa première annonce et/ou sa première boutique, en totale autonomie").
// Screenshots of every step land in test-results/e2e-launch/shots.

process.env.FIREBASE_AUTH_EMULATOR_HOST ??= "127.0.0.1:9099";
const SHOTS = "test-results/e2e-launch/shots";
const PASSWORD = ["Porte", "Tanger", "2026!"].join("-");
const STAFF_PASSWORD = ["Porte", "Ouverte", "2026"].join("-");
const STAFF_EMAIL = "moderator.launch.e2e@aalan.test";
const WHATSAPP = { appSecret: "e2e-whatsapp-app-secret", phoneNumberId: "100000000000001", displayNumber: "212600000000" };
const admin = "http://admin.localhost:3200";
const run = () => `${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
const MINIMAL_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");

test.beforeEach(({ page }) => stubGoogleScript(page));

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

/** Uncaught errors, CSP violations and failed API calls the person would hit. */
function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`pageerror ${error.message}`));
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith("/api/") && response.status() >= 500) problems.push(`${response.status()} ${url.pathname}`);
  });
  return problems;
}

async function waitForTurnstile(page: Page): Promise<void> {
  const widget = page.locator("[data-turnstile]");
  if ((await widget.count()) > 0) await expect(widget.first()).toHaveAttribute("data-turnstile", "ready", { timeout: 20_000 });
}

function signedInbound(from: string, body: string): { raw: string; signature: string } {
  const raw = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ id: "WABA", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { display_phone_number: WHATSAPP.displayNumber, phone_number_id: WHATSAPP.phoneNumberId }, contacts: [{ profile: { name: "Test" }, wa_id: from }], messages: [{ from, id: `wamid.launch.${run()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body } }] } }] }],
  });
  return { raw, signature: `sha256=${createHmac("sha256", WHATSAPP.appSecret).update(raw).digest("hex")}` };
}

/** Invitation link, then the sign-up form, as an invited person does it. */
async function signUp(page: Page, email: string, name: string, prefix: string): Promise<void> {
  await ownClientIp(page);
  await page.goto(`/api/preview?pro=${LAUNCH.code}`);
  await expect(page).toHaveURL(/\/fr\/inscription\?next=%2Ffr%2Fpro$/);
  await shot(page, `${prefix}-01-inscription`);
  await page.getByLabel("Nom affiché").fill(name);
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
  await page.getByRole("checkbox", { name: /conditions générales d'utilisation/i }).check();
  await waitForTurnstile(page);
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible({ timeout: 15_000 });
  await shot(page, `${prefix}-02-boite-mail`);
}

/** WhatsApp check of a fresh number from /fr/verifications (Meta's signed webhook played by the test). */
async function verifyPhone(page: Page, request: APIRequestContext, prefix: string, international = false): Promise<void> {
  const digits = `${Date.now() % 100_000_000}`.padStart(8, "0");
  const typed = international ? `+33 6 ${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4, 6)} ${digits.slice(6, 8)}` : `061${digits.slice(1)}`;
  const from = international ? `336${digits}` : `21261${digits.slice(1)}`;
  await page.goto("/fr/verifications");
  await expect(page.getByRole("heading", { level: 1, name: "Vérifier mon numéro" })).toBeVisible({ timeout: 15_000 });
  await shot(page, `${prefix}-verif-1-saisie`);
  await page.getByLabel("Numéro de mobile").fill(typed);
  const started = page.waitForResponse((response) => response.url().endsWith("/api/auth/phone/start") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Obtenir mon code" }).click();
  const answer = (await (await started).json()) as { status: string; code: string };
  expect(answer.status).toBe("pending");
  await expect(page.getByText(answer.code, { exact: true })).toBeVisible();
  await shot(page, `${prefix}-verif-2-code`);
  const hit = signedInbound(from, `AALAN ${answer.code}`);
  expect((await request.post("/api/webhooks/whatsapp", { data: hit.raw, headers: { "content-type": "application/json", "x-hub-signature-256": hit.signature } })).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Numéro vérifié" })).toBeVisible({ timeout: 20_000 });
  await shot(page, `${prefix}-verif-3-ok`);
}

async function seedStaff(): Promise<void> {
  const app = firebase();
  const auth = getAuth(app);
  const uid = await auth
    .createUser({ email: STAFF_EMAIL, password: STAFF_PASSWORD, emailVerified: true, displayName: "Modération lancement" })
    .then((record) => record.uid)
    .catch(async (error: { code?: string }) => {
      if (error.code !== "auth/email-already-exists") throw error;
      return (await auth.getUserByEmail(STAFF_EMAIL)).uid;
    });
  await auth.setCustomUserClaims(uid, { role: "moderator", v: 2 });
  await getFirestore(app).collection("staff").doc(uid).set({ email: STAFF_EMAIL, displayName: "Modération lancement", role: "moderator", invitedBy: "script", createdAt: new Date() });
}

async function validateShop(browser: Browser, shopName: string): Promise<void> {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-dev-access-email": STAFF_EMAIL } });
  const page = await context.newPage();
  await page.goto(`${admin}/connexion`);
  await page.getByLabel("Mot de passe", { exact: true }).fill(STAFF_PASSWORD);
  await waitForTurnstile(page);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(`${admin}/`);
  await page.goto(`${admin}/pros`);
  await page.getByRole("link", { name: new RegExp(shopName) }).click();
  await shot(page, "pro-07-admin-dossier");
  await page.getByLabel("Registre consulté").selectOption("ompic");
  await page.getByRole("button", { name: "Valider la boutique" }).click();
  await expect(page).toHaveURL(`${admin}/pros`, { timeout: 15_000 });
  await context.close();
}

test.describe("before the opening, with the invitation", () => {
  test.setTimeout(300_000);

  test("standard: sign-up, link opened on another device, French mobile checked, then Vendre", async ({ page, request, browser }) => {
    const problems = watch(page);
    const email = `std-${run()}@aalan.test`;
    await signUp(page, email, "Samira Test", "std");

    // The link opened from a phone's mail app: no pass, no sign-up cookie (2 Dec 2026 bug).
    const mail = await waitForMail(request, email, "verifyEmail");
    const phone = await browser.newContext();
    const other = await phone.newPage();
    await stubGoogleScript(other);
    const otherProblems = watch(other);
    await other.goto(mail.data.actionUrl!);
    await expect(other.getByRole("heading", { name: "Confirmez votre adresse" })).toBeVisible({ timeout: 15_000 });
    await shot(other, "std-03-lien-autre-appareil");
    await other.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
    await waitForTurnstile(other);
    await other.getByRole("button", { name: "Confirmer et me connecter" }).click();
    await expect(other.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible({ timeout: 15_000 });
    await shot(other, "std-04-adresse-confirmee");
    // The pass came back with the link: the next pages open in that browser too.
    expect((await phone.cookies()).some((cookie) => cookie.name === "__Host-preview")).toBe(true);

    await verifyPhone(other, request, "std", true);

    // Vendre before the opening: the opening date and the Pro way in, before any category pick.
    await other.getByRole("link", { name: /^Vendre/ }).click();
    await expect(other.getByTestId("posting-soon")).toBeVisible({ timeout: 15_000 });
    await expect(other.getByText(/heure du Maroc/)).toBeVisible();
    await shot(other, "std-05-vendre");
    await other.getByTestId("posting-soon").getByRole("link", { name: "Espace Pro" }).click();
    await expect(other).toHaveURL(/\/fr\/pro$/);
    await shot(other, "std-06-espace-pro");
    await phone.close();
    expect([...problems, ...otherProblems].filter((line) => !/\/api\/messages\/(?:stream|unread)/.test(line))).toEqual([]);
  });

  test("Pro: sign-up, same device, WhatsApp check from the Pro page, application, validation, shop, first listing", async ({ page, request, browser }) => {
    await seedStaff();
    const problems = watch(page);
    const id = run();
    const email = `pro-${id}@aalan.test`;
    const shopName = `Boutique Lancement ${id.replace(/\d/g, "")}`;
    await signUp(page, email, "Youssef Test", "pro");
    const mail = await waitForMail(request, email, "verifyEmail");
    await page.goto(mail.data.actionUrl!);
    await expect(page.getByRole("heading", { name: "Adresse confirmée" })).toBeVisible({ timeout: 15_000 });
    await shot(page, "pro-03-adresse-confirmee");
    await page.getByRole("link", { name: "Reprendre où vous en étiez" }).click();
    await expect(page).toHaveURL(/\/fr\/pro$/);
    await expect(page.getByRole("heading", { name: "Ouvrir une boutique Pro sur Aalan" })).toBeVisible({ timeout: 15_000 });
    await shot(page, "pro-04-espace-pro");

    // The WhatsApp link of the Pro page, then back to the application.
    await page.getByRole("link", { name: /le vérifier dès maintenant par WhatsApp/ }).click();
    await expect(page).toHaveURL(/\/fr\/verifications/);
    await verifyPhone(page, request, "pro");
    await page.goto("/fr/pro");
    await expect(page.getByText("Votre compte remplit les conditions pour demander un compte Pro.")).toBeVisible({ timeout: 15_000 });

    await page.getByRole("radio", { name: /^Boutique/ }).check();
    await page.getByLabel("Nom de la boutique").fill(shopName);
    await page.getByLabel("Présentation").fill("Artisanat de Fès : cuir, céramique et zellige.");
    await page.getByRole("combobox", { name: /Ville/ }).fill("Casab");
    await page.getByRole("option", { name: "Casablanca", exact: true }).click();
    await page.getByRole("radio", { name: /Auto-entrepreneur/ }).check();
    await page.getByRole("textbox", { name: "ICE", exact: true }).fill(`0012345670${String(Date.now() % 100_000).padStart(5, "0")}`);
    const ae = page.getByLabel(/auto-entrepreneur/i).and(page.getByRole("textbox"));
    await ae.first().fill("AE12345");
    await page.locator('input[type="file"]').setInputFiles({ name: "carte-ae.pdf", mimeType: "application/pdf", buffer: MINIMAL_PDF });
    await expect(page.getByText("Document reçu")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("checkbox", { name: /Je certifie que ces informations sont exactes/ }).check();
    await shot(page, "pro-05-demande-remplie");
    await waitForTurnstile(page);
    await page.getByRole("button", { name: "Envoyer ma demande" }).click();
    await expect(page.getByRole("heading", { name: "Demande en cours de vérification" })).toBeVisible({ timeout: 15_000 });
    await shot(page, "pro-06-demande-envoyee");

    await validateShop(browser, shopName);

    // Validation revokes the sessions: sign in again, as the mail says.
    await page.goto("/fr/pro");
    if (page.url().includes("/connexion")) {
      await shot(page, "pro-08-reconnexion");
      await page.getByLabel("Adresse e-mail").fill(email);
      await page.getByLabel("Mot de passe", { exact: true }).fill(PASSWORD);
      await waitForTurnstile(page);
      await page.getByRole("button", { name: "Se connecter" }).click();
    }
    await expect(page.getByRole("heading", { name: shopName, level: 2 })).toBeVisible({ timeout: 15_000 });
    await shot(page, "pro-09-tableau-de-bord");

    // First listing, before the opening.
    await page.goto("/fr/deposer");
    await expect(page.getByRole("heading", { level: 1, name: "Déposer une annonce" })).toBeVisible({ timeout: 15_000 });
    await shot(page, "pro-10-deposer");
    await page.getByRole("radio", { name: "Maison & Jardin" }).click();
    await shot(page, "pro-11-sous-categories");
    const created = page.waitForResponse((response) => response.url().endsWith("/api/listings") && response.request().method() === "POST");
    await page.getByRole("radio").filter({ hasText: /Décoration/ }).first().click();
    const answer = await created;
    await shot(page, "pro-12-apres-creation");
    expect(answer.status(), await answer.text()).toBe(201);
    // From here the wizard: walk it as far as it goes, a screenshot per step.
    for (let step = 0; step < 10; step++) {
      const path = new URL(page.url()).pathname;
      if (path.endsWith("/apercu") || path.endsWith("/termine")) break;
      await fillStep(page, path, id);
      await shot(page, `pro-13-etape-${step}-${path.split("/").pop()}`);
      await page.getByRole("button", { name: "Continuer" }).click();
      await page.waitForTimeout(1500);
    }
    await shot(page, "pro-14-apercu");
    await page.getByRole("checkbox", { name: /conditions générales d'utilisation/ }).check();
    const published = page.waitForResponse((response) => /\/api\/listings\/[^/]+\/publish$/.test(response.url()) && response.request().method() === "POST");
    await page.getByRole("button", { name: /Publier/ }).click();
    const result = await published;
    expect(result.status(), await result.text()).toBeLessThan(300);
    // Before the opening: "ready, visible at the opening", no link to a page still behind the door.
    await expect(page.getByRole("heading", { level: 1, name: "Votre annonce est prête" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/heure du Maroc/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Voir l'annonce" })).toHaveCount(0);
    await shot(page, "pro-15-publiee");
    await page.goto("/fr/mes-annonces");
    await page.waitForTimeout(2000);
    await shot(page, "pro-16-mes-annonces");
    expect(problems.filter((line) => !/\/api\/messages\/(?:stream|unread)/.test(line))).toEqual([]);
  });
});

/** Fills whatever the current wizard step asks for, generically. */
async function fillStep(page: Page, path: string, id: string): Promise<void> {
  const step = path.split("/").pop();
  if (step === "criteres") {
    for (const group of await page.getByRole("radiogroup").all()) {
      const radios = group.getByRole("radio");
      if ((await radios.count()) > 0 && (await group.getByRole("radio", { checked: true }).count()) === 0) await radios.first().click();
    }
    for (const select of await page.locator("main select").all()) {
      if (!(await select.inputValue())) await select.selectOption({ index: 1 });
    }
  } else if (step === "titre") {
    await page.getByRole("textbox", { name: /Titre de l'annonce/ }).fill(`Plateau en cuivre ciselé ${id}`);
  } else if (step === "description") {
    await page.getByRole("textbox", { name: /^Description/ }).fill(`Plateau en cuivre ciselé à la main à Fès, 60 cm de diamètre, pieds en bois de cèdre. Réf. ${id}.`);
  } else if (step === "photos") {
    const grid = randomBytes(20 * 15 * 3);
    const jpeg = await sharp(grid, { raw: { width: 20, height: 15, channels: 3 } }).resize(1600, 1200, { kernel: "nearest" }).jpeg({ quality: 85 }).toBuffer();
    await page.locator('input[type="file"][multiple]').setInputFiles([{ name: "plateau.jpg", mimeType: "image/jpeg", buffer: jpeg }]);
    await expect(page.getByText("Couverture", { exact: true })).toBeVisible({ timeout: 60_000 });
  } else if (step === "prix") {
    await page.getByRole("textbox", { name: /^Prix/ }).fill("850");
  } else if (step === "lieu") {
    const city = page.getByRole("combobox", { name: /Ville/ });
    if (!(await city.inputValue())) {
      await city.fill("Casab");
      await page.getByRole("option", { name: "Casablanca", exact: true }).click();
    }
  }
}
