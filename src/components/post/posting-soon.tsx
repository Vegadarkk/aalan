import { Store } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { ErrorBanner } from "@/components/feedback/error-banner";
import { openingDate } from "@/components/launch/launch-screen";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/config/site";
import { Link } from "@/i18n/navigation";

// /deposer before the opening for an account that cannot post yet (src/lib/launch/early.ts): the
// date posting opens and the Pro way in, before any category is picked.

export async function PostingSoon({ locale, opensAt }: { locale: Locale; opensAt: Date }) {
  const t = await getTranslations({ locale, namespace: "Listing.start" });
  return (
    <div className="flex flex-col gap-8" data-testid="posting-soon">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold text-balance">{t("title")}</h1>
      </header>
      <ErrorBanner
        tone="info"
        title={t("soonTitle")}
        action={
          <Button asChild variant="outline" size="sm" className="max-sm:h-11">
            <Link href="/">{t("soonHome")}</Link>
          </Button>
        }
      >
        {t("soonBody", { date: openingDate(locale, opensAt) })}
      </ErrorBanner>
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Store aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-1">
            <h2 className="font-semibold">{t("soonProTitle")}</h2>
            <p className="text-sm text-foreground-muted">{t("soonProBody")}</p>
          </div>
        </div>
        <Button asChild variant="structure" size="sm" className="shrink-0 max-sm:h-11">
          <Link href="/pro">{t("proSpace")}</Link>
        </Button>
      </section>
    </div>
  );
}
