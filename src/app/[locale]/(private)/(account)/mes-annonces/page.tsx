import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Container } from "@/components/layout/container";
import { PageSkeleton } from "@/components/feedback/skeletons";
import { openingDate } from "@/components/launch/launch-screen";
import { MyListingsView } from "@/components/listings/owner/my-listings-view";
import { pageLocale } from "@/i18n/params";
import { opening } from "@/lib/launch/early";
import { isClosed } from "@/lib/launch/gate";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const locale = pageLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "MyListings" });
  return { title: t("title") };
}

export default async function MyListingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = pageLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "MyListings" });
  // Before the opening (invited shops publish early): the listings "En ligne" are hidden until then.
  const opensAt = opening();
  const upcoming = opensAt && isClosed(opensAt, new Date()) ? openingDate(locale, opensAt) : undefined;
  return (
    <Container className="max-w-3xl py-10 lg:py-14">
      {/* useSearchParams (the selected tab) needs a Suspense boundary (design §8). */}
      <Suspense fallback={<PageSkeleton label={t("loading")} />}>
        <MyListingsView opening={upcoming} />
      </Suspense>
    </Container>
  );
}
