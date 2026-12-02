"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { STATS_API } from "@/lib/contracts/endpoints";

// The site's audience beacon (src/lib/audience, owner 2 Dec 2026): one same-origin POST per page
// shown, the referrer and query (UTM) on a page load's first view only. No cookie, no storage, no
// third party. Fire and forget: never retried, never shown, never blocks the page.

let firstView = true;

export function AudienceBeacon() {
  const pathname = usePathname();
  useEffect(() => {
    const body: { p: string; r?: string; q?: string } = { p: window.location.pathname.slice(0, 512) };
    if (firstView) {
      firstView = false;
      if (document.referrer) body.r = document.referrer.slice(0, 1024);
      if (window.location.search) body.q = window.location.search.slice(0, 1024);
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
