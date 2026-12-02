import { describe, expect, it } from "vitest";
import { applicationAlert } from "@/lib/pro/application-alert";
import type { ProProfileDoc } from "@/lib/pro/profile-schema";

const doc = (patch: Partial<ProProfileDoc> = {}): ProProfileDoc =>
  ({
    name: "Garage Atlas",
    citySlug: "casablanca",
    sector: "dealer",
    legal: { form: "societe", ice: "001234567000089", rc: "12345", if: "6789" },
    kybc: { status: "submitted", iceFormatOk: true, uploadIds: ["a", "b"], phoneToCheck: "+212612345678" },
    ...patch,
  }) as ProProfileDoc;

describe("applicationAlert", () => {
  it("names the shop, links the back office file and carries no applicant contact", () => {
    const event = applicationAlert("p_1", doc(), { revalidation: false, adminHost: "admin.aalan.ma" });
    expect(event.severity).toBe("P2");
    expect(event.title).toBe("Nouvelle demande Pro : Garage Atlas (p_1)");
    expect(event.body).toContain("concession · société · casablanca");
    expect(event.body).toContain("2 pièce(s), numéro à vérifier, ICE au bon format.");
    expect(event.body).toContain("https://admin.aalan.ma/pros/p_1");
    expect(event.body).not.toContain("+212");
    expect(event.body).not.toContain("001234567000089");
  });

  it("marks a revalidation, a general shop and a missing admin host", () => {
    const event = applicationAlert("p_2", doc({ sector: undefined, kybc: { status: "submitted", iceFormatOk: false, uploadIds: ["a"] } }), { revalidation: true });
    expect(event.title).toBe("Revalidation Pro : Garage Atlas (p_2)");
    expect(event.body).toContain("boutique · société");
    expect(event.body).toContain("1 pièce(s), numéro déjà vérifié, ICE à contrôler.");
    expect(event.body).toContain("fiche p_2");
  });
});
