import { t } from "./locale";
import { tabId } from "./api";
import React, { useRef, useState } from "react";
import {
  Download,
  FileText,
  ShieldCheck,
  ShieldX,
  Upload,
  ExternalLink,
} from "lucide-react";
import type { CaseView } from "../shared/model";
import { reportFingerprint } from "../../off-chain/src/report-fingerprint";
import { Payment } from "./Payment";
const explorer = (hash: string) => "https://preprod.cexplorer.io/tx/" + hash;
export function Report({
  c,
  customer,
  update,
}: {
  c: CaseView;
  customer: boolean;
  update: (v: CaseView) => void;
}) {
  const [result, set] = useState<{
    status: string;
    hash?: string;
    name?: string;
  }>({ status: "idle" });
  const token = useRef(0);
  async function verify(file?: File) {
    const n = ++token.current;
    if (!file) {
      set({ status: "idle" });
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      set({ status: "too-large" });
      return;
    }
    set({ status: "busy" });
    try {
      const hash = await reportFingerprint(await file.arrayBuffer());
      if (token.current === n)
        set({
          status: hash === c.digest ? "match" : "mismatch",
          name: file.name,
          hash,
        });
    } catch {
      if (token.current === n) set({ status: "error" });
    }
  }
  return (
    <>
      <div className="phases">
        {[
          t("Auftrag", "Request"),
          t("Bestätigung", "Confirmation"),
          t("Fragen", "Questions"),
          t("Prüfung", "Review"),
          t("Bericht & Zahlung", "Report & payment"),
        ].map((v) => (
          <span key={v}>{v}</span>
        ))}
      </div>
      <section className="card sheet reporthead">
        <div className="pdficon">
          <FileText size={40} />
          <small>PDF</small>
        </div>
        <div className="lead">
          <span className="eyebrow">{t("Nächster Schritt · Sie sind dran", "Next step · Your turn")}</span>
          <h1>{t("Ihr Bericht ist freigegeben", "Your report is ready")}</h1>
          <p>
            {t("Preassessment, Version 1 ·", "Pre-assessment, version 1 ·")} {c.senior} ·{" "}
            {new Date(c.released!).toLocaleDateString(t("de-DE", "en-GB"))}
          </p>
          <span className="chip ok">
            {c.chain.delivery
              ? t("Fingerprint auf Preprod bestätigt", "Fingerprint confirmed on Preprod")
              : t("Freigegebene Berichtsversion", "Approved report version")}
          </span>
        </div>
        <a
          className="btn p"
          href={"/api/cases/" + c.id + "/report.pdf?tab=" + tabId()}
          download
        >
          <Download />
          {t("Bericht herunterladen", "Download report")}
        </a>
      </section>
      <div className="columns equal">
        <section className="card sheet">
          <h2>
            <span className="stepno">2</span>{t("Datei prüfen", "Verify file")}
          </h2>
          <p>
            {t("Ihr Browser berechnet den Fingerprint der PDF. Die Datei bleibt auf Ihrem Gerät.", "Your browser calculates the PDF fingerprint. The file stays on your device.")}
          </p>
          <label className="drop">
            <Upload />
            {t("PDF zum Prüfen auswählen", "Select PDF to verify")}
            <input
              type="file"
              aria-label={t("PDF zum Prüfen auswählen", "Select PDF to verify")}
              accept="application/pdf,.pdf"
              onChange={(e) => {
                void verify(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <div aria-live="polite">
            {result.status === "match" || result.status === "mismatch" ? (
              <div
                className={
                  "result " + (result.status === "match" ? "ok" : "bad")
                }
              >
                <h3>
                  {result.status === "match" ? <ShieldCheck /> : <ShieldX />}
                  {result.status === "match"
                    ? t("Stimmt überein", "Match")
                    : t("Stimmt nicht überein", "Mismatch")}
                </h3>
                <p>
                  {result.name}{" "}
                  {result.status === "match"
                    ? t("entspricht der freigegebenen PDF.", "matches the approved PDF.")
                    : t("weicht von der freigegebenen PDF ab.", "differs from the approved PDF.")}
                </p>
                <small>{t("SHA-256 der gewählten Datei", "Selected file SHA-256")}</small>
                <code>{result.hash}</code>
              </div>
            ) : (
              <p>
                {
                  (
                    {
                      busy: t("Datei wird geprüft …", "Checking file …"),
                      "too-large": t("Die Datei ist größer als 25 MB.", "The file exceeds 25 MB."),
                      error: t("Datei konnte nicht gelesen werden.", "Unable to read the file."),
                    } as Record<string, string>
                  )[result.status]
                }
              </p>
            )}
          </div>
          <small>{t("SHA-256 der freigegebenen PDF", "Approved PDF SHA-256")}</small>
          <code>{c.digest}</code>
        </section>
        <section className="card sheet">
          <h2>
            <span className="stepno">3</span>{t("Lieferung und Zahlung", "Delivery and payment")}
          </h2>
          {(["funding", "delivery", "settlement"] as const).map((stage, i) => (
            <div className="payment" key={stage}>
              <span className={"chip " + (c.chain[stage] ? "ok" : "mute")}>
                {c.chain[stage] ? t("Bestätigt", "Confirmed") : t("Offen", "Open")}
              </span>
              <div>
                <strong>
                  {
                    [
                      t("Honorar hinterlegt", "Fee in escrow"),
                      t("Berichtsfingerprint registriert", "Report fingerprint registered"),
                      t("Honorar ausgezahlt", "Fee paid out"),
                    ][i]
                  }
                </strong>
                {c.chain[stage] && (
                  <a
                    href={explorer(c.chain[stage]!)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Cardano Preprod <ExternalLink size={14} />
                  </a>
                )}
              </div>
            </div>
          ))}
          <p className="lbl">
            {c.chain.delivery
              ? t("Die bestätigte Lieferung gehört zu diesem Auftrag und seiner Prüfer-Wallet.", "The confirmed delivery is linked to this assessment and its assessor’s wallet.")
              : t("Ein öffentlicher Beleg ist für diese Berichtsversion noch offen.", "There is no public receipt yet for this report version.")}
          </p>
          {customer && (
            <Payment
              c={c}
              verified={result.status === "match"}
              onUpdate={update}
            />
          )}
        </section>
      </div>
    </>
  );
}
