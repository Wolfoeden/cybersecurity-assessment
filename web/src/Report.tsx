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
          "Auftrag",
          "Bestätigung",
          "Fragen",
          "Prüfung",
          "Bericht & Zahlung",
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
          <span className="eyebrow">Nächster Schritt · Sie sind dran</span>
          <h1>Ihr Bericht ist freigegeben</h1>
          <p>
            Preassessment, Version 1 · {c.senior} ·{" "}
            {new Date(c.released!).toLocaleDateString("de-DE")}
          </p>
          <span className="chip ok">
            {c.chain.delivery
              ? "Fingerprint auf Preprod bestätigt"
              : "Freigegebene Berichtsversion"}
          </span>
        </div>
        <a
          className="btn p"
          href={"/api/cases/" + c.id + "/report.pdf?tab=" + tabId()}
          download
        >
          <Download />
          Bericht herunterladen
        </a>
      </section>
      <div className="columns equal">
        <section className="card sheet">
          <h2>
            <span className="stepno">2</span>Datei prüfen
          </h2>
          <p>
            Ihr Browser berechnet den Fingerprint der PDF. Die Datei bleibt auf
            Ihrem Gerät.
          </p>
          <label className="drop">
            <Upload />
            PDF zum Prüfen auswählen
            <input
              type="file"
              aria-label="PDF zum Prüfen auswählen"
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
                    ? "Stimmt überein"
                    : "Stimmt nicht überein"}
                </h3>
                <p>
                  {result.name}{" "}
                  {result.status === "match"
                    ? "entspricht der freigegebenen PDF."
                    : "weicht von der freigegebenen PDF ab."}
                </p>
                <small>SHA-256 der gewählten Datei</small>
                <code>{result.hash}</code>
              </div>
            ) : (
              <p>
                {
                  (
                    {
                      busy: "Datei wird geprüft …",
                      "too-large": "Die Datei ist größer als 25 MB.",
                      error: "Datei konnte nicht gelesen werden.",
                    } as Record<string, string>
                  )[result.status]
                }
              </p>
            )}
          </div>
          <small>SHA-256 der freigegebenen PDF</small>
          <code>{c.digest}</code>
        </section>
        <section className="card sheet">
          <h2>
            <span className="stepno">3</span>Lieferung und Zahlung
          </h2>
          {(["funding", "delivery", "settlement"] as const).map((stage, i) => (
            <div className="payment" key={stage}>
              <span className={"chip " + (c.chain[stage] ? "ok" : "mute")}>
                {c.chain[stage] ? "Bestätigt" : "Offen"}
              </span>
              <div>
                <strong>
                  {
                    [
                      "Honorar hinterlegt",
                      "Berichtsfingerprint registriert",
                      "Honorar ausgezahlt",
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
              ? "Die bestätigte Lieferung gehört zu diesem Auftrag und seiner Prüfer-Wallet."
              : "Ein öffentlicher Beleg ist für diese Berichtsversion noch offen."}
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
