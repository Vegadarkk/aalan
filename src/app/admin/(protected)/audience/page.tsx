import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inputClassName } from "@/components/ui/input";
import { requirePageStaff } from "@/lib/auth/current-user";
import { DIRECT, OTHER } from "@/lib/audience/classify";
import type { AudienceEvent, CountRow } from "@/lib/audience/model";
import { parsePeriod, PERIOD_UNITS, type PeriodUnit } from "@/lib/audience/period";
import { audienceReport, type FunnelCounts, type SeriesPoint } from "@/lib/audience/report";
import { cn } from "@/lib/utils";
import { formatDateTime } from "../../_lib/moderation-format";
import { Panel } from "../../_components/panel";

// Audience of the site (owner, 2 Dec 2026), admins only: visits, visitors, page views of a day, a
// week, a month, a year or free dates against the period before, where the visits come from
// (sources, campaigns, referrers), what they see, from which country and device, and the funnel
// (opening list, accounts, Pro applications, listings). Measured without cookies (src/lib/audience).

export const metadata: Metadata = { title: "Audience" };
export const dynamic = "force-dynamic";

const number = new Intl.NumberFormat("fr-FR");
const percent = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const regions = new Intl.DisplayNames(["fr"], { type: "region" });

const UNIT_LABEL: Record<PeriodUnit, string> = { jour: "Jour", semaine: "Semaine", mois: "Mois", annee: "Année", libre: "Dates libres" };

const EVENT_LABEL: Record<AudienceEvent, string> = {
  optin: "Inscriptions à la liste d'ouverture",
  optin_ok: "Inscriptions confirmées",
  signup: "Comptes créés",
  pro_apply: "Demandes Pro",
  listing: "Annonces déposées",
};

const SOURCE_LABEL: Record<string, string> = {
  [DIRECT]: "Accès direct",
  google: "Google (recherche)",
  "google-ads": "Google Ads",
  bing: "Bing",
  "autres-moteurs": "Autres moteurs",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  x: "X",
  whatsapp: "WhatsApp",
  linkedin: "LinkedIn",
  snapchat: "Snapchat",
  "e-mail": "Messagerie e-mail",
};

const sourceLabel = (key: string) => SOURCE_LABEL[key] ?? key;
function countryLabel(code: string): string {
  if (code === "XX") return "Inconnu";
  if (code === "T1") return "Réseau Tor";
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function Delta({ now, before }: { now: number; before: number }) {
  if (before === 0) return <span className="text-xs text-foreground-muted">{now === 0 ? "stable" : "nouveau"}</span>;
  const change = (now - before) / before;
  const flat = Math.abs(change) < 0.005;
  return (
    <span className={cn("text-xs font-medium tabular-nums", flat ? "text-foreground-muted" : change > 0 ? "text-success" : "text-danger")}>
      {flat ? "stable" : `${change > 0 ? "+" : "−"}${percent.format(Math.abs(change))}`}
    </span>
  );
}

function Kpi({ label, value, now, before, hint }: { label: string; value: string; now: number; before: number; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 py-3 pe-4 lg:px-4 lg:first:ps-0">
      <dt className="text-sm text-foreground-muted" title={hint}>
        {label}
      </dt>
      <dd className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-2xl font-semibold tabular-nums">{value}</span>
        <Delta now={now} before={before} />
      </dd>
    </div>
  );
}

function Chart({ points, bucketHint }: { points: SeriesPoint[]; bucketHint: string }) {
  const max = Math.max(1, ...points.map((point) => point.pageviews));
  const every = Math.max(1, Math.ceil(points.length / 12));
  const empty = points.every((point) => point.pageviews === 0);
  return (
    <figure className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-foreground-muted">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-sm bg-structure" />
          Visites
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-sm bg-structure/25" />
          Pages vues
        </span>
        <span className="ms-auto">{bucketHint}</span>
      </div>
      <div className="relative h-56 border-b border-border">
        {empty ? <p className="absolute inset-0 grid place-items-center text-sm text-foreground-muted">Aucune visite mesurée sur cette période.</p> : null}
        <ol className="flex h-full items-end gap-px sm:gap-0.5">
          {points.map((point) => (
            <li key={point.key} className="group relative flex h-full min-w-0 flex-1 items-end" title={`${point.label} : ${number.format(point.visits)} visites, ${number.format(point.pageviews)} pages vues`}>
              <span className="sr-only">{`${point.label} : ${number.format(point.visits)} visites, ${number.format(point.pageviews)} pages vues`}</span>
              <span aria-hidden="true" className="absolute inset-x-0 bottom-0 rounded-t-sm bg-structure/25 group-hover:bg-structure/35" style={{ height: `${(point.pageviews / max) * 100}%` }} />
              <span aria-hidden="true" className="absolute inset-x-[18%] bottom-0 rounded-t-sm bg-structure" style={{ height: `${(point.visits / max) * 100}%` }} />
            </li>
          ))}
        </ol>
      </div>
      <div aria-hidden="true" className="flex gap-px text-[11px] text-foreground-muted sm:gap-0.5">
        {points.map((point, index) => (
          <span key={point.key} className={cn("min-w-0 flex-1 overflow-visible whitespace-nowrap", index % (every * 2) !== 0 && "invisible sm:visible")}>
            {index % every === 0 ? point.label : ""}
          </span>
        ))}
      </div>
    </figure>
  );
}

function Ranked({ title, rows, total, label = (key) => key, empty = "Rien de mesuré sur cette période.", limit = 10, unit = "visites" }: { title: string; rows: CountRow[]; total: number; label?: (key: string) => string; empty?: string; limit?: number; unit?: string }) {
  const shown = rows.filter((row) => row.k !== OTHER).slice(0, limit);
  const rest = rows.reduce((sum, row) => sum + row.n, 0) - shown.reduce((sum, row) => sum + row.n, 0);
  return (
    <Panel title={title} meta={total > 0 ? `${number.format(total)} ${unit}` : undefined}>
      {shown.length === 0 ? (
        <p className="text-sm text-foreground-muted">{empty}</p>
      ) : (
        <ol className="flex flex-col gap-1 text-sm">
          {shown.map((row) => (
            <li key={row.k} className="relative grid grid-cols-[minmax(0,1fr)_auto_3rem] items-center gap-3 overflow-hidden rounded px-2 py-1.5">
              <span aria-hidden="true" className="absolute inset-y-0 start-0 rounded bg-structure/10" style={{ width: `${total > 0 ? Math.max(1, (row.n / total) * 100) : 0}%` }} />
              <span className="relative truncate" title={row.k}>
                {label(row.k)}
              </span>
              <span className="relative tabular-nums">{number.format(row.n)}</span>
              <span className="relative text-end text-xs text-foreground-muted tabular-nums">{total > 0 ? percent.format(row.n / total) : ""}</span>
            </li>
          ))}
          {rest > 0 ? (
            <li className="grid grid-cols-[minmax(0,1fr)_auto_3rem] gap-3 px-2 py-1.5 text-foreground-muted">
              <span>Autres</span>
              <span className="tabular-nums">{number.format(rest)}</span>
              <span className="text-end text-xs tabular-nums">{total > 0 ? percent.format(rest / total) : ""}</span>
            </li>
          ) : null}
        </ol>
      )}
    </Panel>
  );
}

const FUNNEL: { key: keyof FunnelCounts; label: string; event: AudienceEvent }[] = [
  { key: "optinConfirmed", label: "Inscriptions confirmées à la liste d'ouverture", event: "optin_ok" },
  { key: "accounts", label: "Comptes créés", event: "signup" },
  { key: "proApplications", label: "Demandes Pro envoyées", event: "pro_apply" },
  { key: "listings", label: "Annonces créées (brouillons compris)", event: "listing" },
];

function PeriodBar({ unit, label, prevQuery, nextQuery, from, to, today }: { unit: PeriodUnit; label: string; prevQuery: string; nextQuery: string | null; from: string; to: string; today: string }) {
  const arrow = "inline-flex size-9 items-center justify-center rounded-md border border-border-strong bg-surface text-foreground hover:bg-surface-muted";
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 sm:p-5">
      <nav aria-label="Période" className="flex flex-wrap gap-1.5">
        {PERIOD_UNITS.map((value) => (
          <Link
            key={value}
            href={value === "libre" ? `/audience?vue=libre&du=${from}&au=${to}` : `/audience?vue=${value}&date=${to > today ? today : to}`}
            aria-current={value === unit ? "page" : undefined}
            className={cn("rounded-full px-3.5 py-1.5 text-sm", value === unit ? "bg-structure text-structure-foreground" : "bg-surface-muted text-foreground hover:bg-border")}
          >
            {UNIT_LABEL[value]}
          </Link>
        ))}
      </nav>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex w-full min-w-0 items-center gap-3 sm:w-auto">
          <Link href={`/audience?${prevQuery}`} className={cn(arrow, "shrink-0")} aria-label="Période précédente">
            <ChevronLeft aria-hidden="true" className="size-4" />
          </Link>
          <p className="min-w-0 flex-1 text-center text-lg font-semibold first-letter:uppercase sm:flex-none sm:text-start">{label}</p>
          {nextQuery ? (
            <Link href={`/audience?${nextQuery}`} className={cn(arrow, "shrink-0")} aria-label="Période suivante">
              <ChevronRight aria-hidden="true" className="size-4" />
            </Link>
          ) : (
            <span className={cn(arrow, "pointer-events-none shrink-0 opacity-40")} aria-hidden="true">
              <ChevronRight className="size-4" />
            </span>
          )}
        </div>
        <form method="get" action="/audience" className="flex flex-wrap items-end gap-2 sm:ms-auto">
          <input type="hidden" name="vue" value={unit} />
          {unit === "libre" ? (
            <>
              <label className="flex flex-col gap-1 text-xs text-foreground-muted">
                Du
                <input type="date" name="du" defaultValue={from} max={today} required className={cn(inputClassName, "h-9 w-40 text-sm")} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-foreground-muted">
                Au
                <input type="date" name="au" defaultValue={to} max={today} required className={cn(inputClassName, "h-9 w-40 text-sm")} />
              </label>
            </>
          ) : (
            <label className="flex flex-col gap-1 text-xs text-foreground-muted">
              {unit === "jour" ? "Jour" : "Contenant le"}
              <input type="date" name="date" defaultValue={to > today ? today : to} max={today} required className={cn(inputClassName, "h-9 w-40 text-sm")} />
            </label>
          )}
          <Button type="submit" variant="outline" size="sm">
            Afficher
          </Button>
        </form>
      </div>
    </div>
  );
}

export default async function AudiencePage({ searchParams }: { searchParams: SearchParams }) {
  await requirePageStaff(["admin"]);
  const now = new Date();
  const period = parsePeriod(await searchParams, now);
  const report = await audienceReport(period, now);
  const { totals } = report.current;
  const before = report.previous;
  const today = now.toISOString().slice(0, 10);
  const pagesPerVisit = (t: typeof totals) => (t.visits > 0 ? t.pageviews / t.visits : 0);
  const bounce = (t: typeof totals) => (t.visits > 0 ? 1 - t.engaged / t.visits : 0);
  const { dims } = report.current;
  const bucketHint = { hour: "Par heure (UTC)", day: "Par jour", week: "Par semaine", month: "Par mois" }[period.bucket];
  const measuredDays = period.days - report.emptyDays;

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">Audience</h1>
        <p className="mt-1 max-w-prose text-sm text-foreground-muted">
          Mesure sans cookie, comparée à la période précédente de même durée. Jours et heures UTC. Robots, sondes et tests de charge exclus. Calculé le {formatDateTime(report.generatedAt)}.
        </p>
      </div>

      <PeriodBar unit={period.unit} label={period.label} prevQuery={period.prevQuery} nextQuery={period.nextQuery} from={period.from} to={period.to} today={today} />

      <section aria-labelledby="kpi-title" className="rounded-lg border border-border bg-surface p-4 sm:p-5">
        <h2 id="kpi-title" className="sr-only">
          Chiffres clés
        </h2>
        <dl className="grid grid-cols-2 divide-border sm:grid-cols-3 lg:grid-cols-5 lg:divide-x">
          <Kpi label="Visites" value={number.format(totals.visits)} now={totals.visits} before={before.visits} hint="Une visite : des pages vues avec moins de 30 minutes entre deux." />
          <Kpi
            label={period.days > 1 ? "Visiteurs (cumul des jours)" : "Visiteurs uniques"}
            value={number.format(totals.visitors)}
            now={totals.visitors}
            before={before.visitors}
            hint="Sans cookie, un visiteur n'est reconnu que dans la journée : sur plusieurs jours, les visiteurs uniques de chaque jour s'additionnent."
          />
          <Kpi label="Pages vues" value={number.format(totals.pageviews)} now={totals.pageviews} before={before.pageviews} />
          <Kpi label="Pages par visite" value={decimal.format(pagesPerVisit(totals))} now={pagesPerVisit(totals)} before={pagesPerVisit(before)} />
          <Kpi label="Visites d'une seule page" value={percent.format(bounce(totals))} now={bounce(totals)} before={bounce(before)} hint="Taux de rebond : visites qui n'ont vu qu'une page." />
        </dl>
      </section>

      <Panel title="Fréquentation" meta={measuredDays < period.days && period.days > 1 ? `${number.format(measuredDays)} jour(s) mesuré(s) sur ${number.format(period.days)}` : undefined}>
        <Chart points={report.series} bucketHint={bucketHint} />
      </Panel>

      <Panel title="Conversions" meta="Firestore, toute la période">
        {report.funnel ? (
          <div role="region" aria-label="Conversions" tabIndex={0} className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm">
              <thead className="text-foreground-muted">
                <tr>
                  <th scope="col" className="py-2 text-start font-medium">Étape</th>
                  <th scope="col" className="py-2 text-end font-medium">Nombre</th>
                  <th scope="col" className="py-2 text-end font-medium">Évolution</th>
                  <th scope="col" className="py-2 ps-4 text-start font-medium">Principales sources</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-border">
                  <th scope="row" className="py-2.5 text-start font-normal">Inscriptions à la liste d&apos;ouverture (formulaire envoyé)</th>
                  <td className="py-2.5 text-end tabular-nums">{number.format(report.current.events.optin)}</td>
                  <td className="py-2.5 text-end text-xs text-foreground-muted">—</td>
                  <td className="py-2.5 ps-4 text-foreground-muted">{topSources(report.current.eventSources.optin)}</td>
                </tr>
                {FUNNEL.map((step) => (
                  <tr key={step.key} className="border-t border-border">
                    <th scope="row" className="py-2.5 text-start font-normal">{step.label}</th>
                    <td className="py-2.5 text-end font-semibold tabular-nums">{number.format(report.funnel![step.key])}</td>
                    <td className="py-2.5 text-end">{report.previousFunnel ? <Delta now={report.funnel![step.key]} before={report.previousFunnel[step.key]} /> : null}</td>
                    <td className="py-2.5 ps-4 text-foreground-muted">{topSources(report.current.eventSources[step.event])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-foreground-muted">
              Les sources viennent de la visite pendant laquelle l&apos;action a eu lieu, depuis la mise en place de la mesure ; « {EVENT_LABEL.optin} » n&apos;est compté qu&apos;à partir de cette date.
            </p>
          </div>
        ) : (
          <p className="text-sm text-foreground-muted">Les comptages Firestore sont indisponibles pour le moment.</p>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Ranked title="Sources" rows={dims.src} total={totals.visits} label={sourceLabel} />
        <Ranked title="Campagnes (UTM)" rows={dims.utm} total={totals.visits} empty="Aucune visite avec des paramètres UTM sur cette période." />
        <Ranked title="Pages les plus vues" rows={dims.p} total={totals.pageviews} unit="pages vues" limit={15} />
        <Ranked title="Pages d'entrée" rows={dims.in} total={totals.visits} limit={15} />
        <Ranked title="Sites référents" rows={dims.ref} total={totals.visits} empty="Aucun site référent sur cette période." />
        <Ranked title="Pays" rows={dims.cc} total={totals.visits} label={countryLabel} />
        <Ranked title="Appareils" rows={dims.dev} total={totals.visits} label={(key) => key.charAt(0).toUpperCase() + key.slice(1)} />
        <Ranked title="Navigateurs" rows={dims.br} total={totals.visits} />
        <Ranked title="Systèmes" rows={dims.os} total={totals.visits} />
      </div>
    </>
  );
}

function topSources(rows: CountRow[]): string {
  const shown = rows.filter((row) => row.n > 0).slice(0, 3);
  return shown.length === 0 ? "—" : shown.map((row) => `${sourceLabel(row.k === OTHER ? "Autres" : row.k)} (${number.format(row.n)})`).join(", ");
}
