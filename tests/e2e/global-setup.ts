import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

// The phone check is off by default (config/flags, owner 4 Dec 2026: no WhatsApp at the opening);
// the specs of the WhatsApp check (phone.spec.ts, post.spec.ts) run with it on. Written before the
// first test: the server reads config/flags lazily (5-minute cache) and its readiness probe
// (/api/health) does not read it. tests/e2e-launch runs with the defaults, as in production.
export default async function globalSetup(): Promise<void> {
  process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID ?? "demo-aalan" });
  await getFirestore(app).collection("config").doc("flags").set({ phoneVerificationEnabled: true }, { merge: true });
}
