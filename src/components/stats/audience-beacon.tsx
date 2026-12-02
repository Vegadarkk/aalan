"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { ATTRIBUTION_FRAGMENT } from "@/lib/audience/classify";
import { STATS_API } from "@/lib/contracts/endpoints";

// The site's audience beacon (src/lib/audience, owner 2 Dec 2026): one same-origin POST per page
// shown, the referrer and query (UTM) on a page load's first view only. No cookie, no storage, no
// third party. Fire and forget: never retried, never shown, never blocks the page. Pages that drop
// their query (src/proxy.ts) receive the campaign tags in a `#aud=` fragment instead: read on the
// first view, then removed from the address bar.

let firstView = true;

export function AudienceBeacon() {
  const pathname = usePathname();
  useEffect(() => {
    const body: { p: string; r?: string; q?: string } = { p: window.location.pathname.slice(0, 512) };
    if (firstView) {
      firstView = false;
      if (document.referrer) body.r = document.referrer.slice(0, 1024);
      const hash = window.location.hash.slice(1);
      if (hash.startsWith(ATTRIBUTION_FRAGMENT)) {
        try {
          body.q = `?${decodeURIComponent(hash.slice(ATTRIBUTION_FRAGMENT.length))}`.slice(0, 1024);
        } catch {
          // A broken fragment: no campaign for this visit.
        }
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
      } else if (window.location.search) body.q = window.location.search.slice(0, 1024);
    }
    void fetch(STATS_API.hit, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
      keepalive: true,
    }).catch(() => undefined);
  }, [pathname]);
  return null;
}
