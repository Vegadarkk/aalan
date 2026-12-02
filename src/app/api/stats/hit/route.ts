import { requireSameOrigin } from "@/lib/auth/guards";
import { recordHit } from "@/lib/audience/counters";
import { statsHitSchema } from "@/lib/contracts/pro";
import { readJson } from "@/lib/http/json";
import { apiRoute } from "@/lib/http/route";
import { consumeLimit } from "@/lib/rate-limit/limiter";
import { requestIdentity } from "@/lib/rate-limit/keys";
import { isLoadTestRequest } from "@/lib/rate-limit/loadtest";

// POST /api/stats/hit: the audience beacon of every public and member page (src/lib/audience,
// owner 2 Dec 2026). Same origin, no cookie read or set, rate limited; crawlers, our probes and
// load tests, and browsers sending Global Privacy Control or Do Not Track are not counted. Always
// 204: the page never waits on it or learns anything from it. Served while the site is closed.

export const dynamic = "force-dynamic";

const NO_CONTENT = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

export const POST = apiRoute(async (request) => {
  requireSameOrigin(request);
  const input = await readJson(request, statsHitSchema, 4 * 1024);
  if (isLoadTestRequest(request.headers)) return NO_CONTENT();
  const identity = requestIdentity(request.headers);
  // Past a limit the view is dropped silently: the beacon has nothing to retry.
  if (
    (await consumeLimit("stats.hit.ip", identity.ipBucket)).ok &&
    (!identity.ip48 || (await consumeLimit("stats.hit.ip48", identity.ip48)).ok) &&
    (await consumeLimit("stats.hit.global", "stats-hit")).ok
  ) {
    await recordHit({ path: input.p, referrer: input.r, search: input.q }, request.headers);
  }
  return NO_CONTENT();
});
