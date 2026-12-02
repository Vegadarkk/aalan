import type { Alert } from "@/lib/alert/types";
import type { ProProfileDoc } from "./profile-schema";

const SECTOR: Record<NonNullable<ProProfileDoc["sector"]> | "general", string> = {
  general: "boutique",
  dealer: "concession",
  real_estate: "immobilier",
  car_rental: "location de voitures",
  holiday_rental: "location de vacances",
  carrier: "transporteur",
};

const FORM: Record<ProProfileDoc["legal"]["form"], string> = {
  societe: "société",
  auto_entrepreneur: "auto-entrepreneur",
  commercant: "commerçant",
  cooperative: "coopérative",
  entreprise_ue: "entreprise UE",
};

/**
 * The staff alert for a KYBC file just submitted (owner, 2 Dec 2026: flagged the same day, even
 * when the back office is down). Shop data only: no applicant name, e-mail or number. Pure.
 */
export function applicationAlert(proId: string, doc: ProProfileDoc, opts: { revalidation: boolean; adminHost?: string }): Alert {
  const link = opts.adminHost ? `https://${opts.adminHost}/pros/${encodeURIComponent(proId)}` : `fiche ${proId}`;
  const phone = doc.kybc.phoneToCheck ? "numéro à vérifier" : "numéro déjà vérifié";
  return {
    severity: "P2",
    title: `${opts.revalidation ? "Revalidation Pro" : "Nouvelle demande Pro"} : ${doc.name} (${proId})`,
    body: [
      `${SECTOR[doc.sector ?? "general"]} · ${FORM[doc.legal.form]} · ${doc.citySlug}`,
      `${doc.kybc.uploadIds.length} pièce(s), ${phone}, ICE ${doc.kybc.iceFormatOk ? "au bon format" : "à contrôler"}.`,
      `Dossier à examiner : ${link}`,
    ].join("\n"),
  };
}
