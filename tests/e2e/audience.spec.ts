import { expect, test } from "@playwright/test";

// Audience beacon (src/lib/audience, owner 2 Dec 2026): every page sends one same-origin POST to
// /api/stats/hit, with the landing page's referrer and query on the first view only, and sets
// no cookie; a client-side navigation sends the next page without them.

test("public pages send the audience beacon without a cookie, once per page shown", async ({ page, context }) => {
  const bodies: { p: string; r?: string; q?: string }[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/stats/hit") bodies.push(request.postDataJSON() as { p: string; r?: string; q?: string });
  });
  const first = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/stats/hit");
  await page.goto("/fr?utm_source=e2e&utm_campaign=audience");
  expect((await first).status()).toBe(204);
  // The home page drops its query (308, src/proxy.ts): the tags come back from the #aud= fragment, then leave the address bar.
  expect(bodies[0]).toEqual({ p: "/fr", q: "?utm_source=e2e&utm_campaign=audience" });
  await expect(page).toHaveURL(/\/fr$/);
  expect((await context.cookies()).some((cookie) => /aud|visit/i.test(cookie.name))).toBe(false);

  const second = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/stats/hit");
  await page.getByRole("contentinfo").getByRole("link", { name: "Gestion des cookies" }).click();
  await second;
  expect(bodies[1]?.p).toMatch(/^\/fr\/legal\/cookies/);
  expect(bodies[1]?.q).toBeUndefined();
});
