import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Container } from "@/components/layout/container";
import { Skeleton } from "@/components/ui/skeleton";
import { WizardStart } from "@/components/post/start";
import { openingDate } from "@/components/launch/launch-screen";
import { PostingSoon } from "@/components/post/posting-soon";
import { PostWizard } from "@/components/post/wizard";
import { pageLocale } from "@/i18n/params";
import { currentMember } from "@/lib/auth/current-user";
import { opening, postingOpensAtFor } from "@/lib/launch/early";
import { isClosed } from "@/lib/launch/gate";
import { PREVIEW_COOKIE } from "@/lib/launch/preview";
import { parseWizardPath } from "@/lib/listings/client/routes";

// Posting wizard (design D3): `/deposer` (resume or start), `/deposer/{id}`, `/deposer/{id}/{step}`,
// `/deposer/{id}/termine`. The server only validates the URL (404 on an unknown id or step) and
// renders the client shell; the listing itself is fetched from the API by the browser. Before the
// opening, an account that cannot post yet gets the opening date and the Pro way in instead.

type Props = { params: Promise<{ locale: string; path?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = pageLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Listing.wizard" });
  return { title: t("title") };
}

export default async function PostPage({ params }: Props) {
  const { locale: rawLocale, path } = await params;
  const locale = pageLocale(rawLocale);
  setRequestLocale(locale);
  const parsed = parseWizardPath(["deposer", ...(path ?? [])].join("/"));
  if (parsed.invalid) notFound();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const member = await currentMember();
  const soon = postingOpensAtFor((await cookies()).get(PREVIEW_COOKIE)?.value, member?.claims.role);
  if (soon)
    return (
      <Container className="max-w-4xl py-8 lg:py-12">
        <PostingSoon locale={locale} opensAt={soon} />
      </Container>
    );
  // An invited shop before the opening: its listing goes out at the opening, not now.
  const opensAt = opening();
  const upcoming = opensAt && isClosed(opensAt, new Date()) ? openingDate(locale, opensAt) : undefined;
  return (
    <Container className="max-w-4xl py-8 lg:py-12">
      {parsed.id ? (
        // Keyed: another listing id is a fresh wizard (state, autosave, uploads).
        <PostWizard key={parsed.id} listingId={parsed.id} nonce={nonce} opening={upcoming} />
      ) : (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <WizardStart />
        </Suspense>
      )}
    </Container>
  );
}
