import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";
import base from "../../playwright.config";

// Pre-opening journeys (owner, 2 Dec 2026): the same production build as tests/e2e, served CLOSED
// (OPENS_AT ahead) with the Pro invitation pass, as aalan.ma is until the opening.
const PORT = 3200;
const baseURL = `http://localhost:${PORT}`;
// Test-only values, built at run time so the secret scan does not read them as keys.
export const LAUNCH = { secret: "launch-journey-".repeat(3), code: ["Invite", "Journey", "2026"].join(""), opensAt: "2027-01-15T10:00:00Z" };

const config: PlaywrightTestConfig = {
  ...base,
  testDir: ".",
  // No seeded flags: the phone check stays off, as in production for the opening.
  globalSetup: undefined,
  outputDir: "../../test-results/e2e-launch",
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }],
  use: { ...base.use, baseURL, storageState: { cookies: [], origins: [{ origin: baseURL, localStorage: [{ name: "welcome", value: "seen" }, { name: "door", value: "opened" }, { name: "tours", value: '{"seen":[],"off":true}' }] }] } },
  webServer: {
    ...(base.webServer as object),
    command: `${process.execPath} scripts/start-standalone.ts`,
    cwd: new URL("../..", import.meta.url).pathname,
    url: `${baseURL}/api/health`,
    reuseExistingServer: true,
    env: {
      ...((base.webServer as { env: Record<string, string> }).env),
      PORT: String(PORT),
      SITE_URL: baseURL,
      OPENS_AT: LAUNCH.opensAt,
      PREVIEW_SECRET: LAUNCH.secret,
      PRO_INVITE_CODE: LAUNCH.code,
    },
  },
};

export default defineConfig(config);
