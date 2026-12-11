import { caseText } from "./caseText";
import { t } from "./locale";
import React, { useRef, useState } from "react";
import type { Anchor } from "./caseTypes";

export async function matchesFingerprint(file: Blob, fingerprint: string) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return hex === fingerprint;
}

export function PdfProof({ report }: { report: NonNullable<Anchor["report"]> }) {
  const selection = useRef(0);
  const [result, setResult] = useState("");
  const confirmed = report.state === "anchored" && !!report.hash;
  async function check(file?: File) {
    const current = ++selection.current;
    if (!file) return setResult("");
    if (file.size > 64 * 1024 * 1024) return setResult("Die Datei ist größer als 64 MB.");
    setResult("Datei wird geprüft …");
    try {
      const match = await matchesFingerprint(file, report.fingerprint);
      if (current === selection.current) setResult(match
        ? "Die Datei stimmt mit dem auf Cardano bestätigten Prüfbericht überein."
        : "Die Datei stimmt nicht mit diesem Prüfbericht überein.");
    } catch {
      if (current === selection.current) setResult("Datei konnte nicht gelesen werden.");
    }
  }
  return <details className="proof-details">
    <summary>{confirmed ? t("PDF auf Echtheit prüfen", "Verify PDF authenticity") : t("Fingerprint der PDF", "PDF fingerprint")}</summary>
    {confirmed && <>
      <p className="lbl note">{t("Wählen Sie Ihren Bericht aus. Die Datei bleibt auf Ihrem Gerät.", "Select your report. The file stays on your device.")}</p>
      <input type="file" accept=".pdf,application/pdf" aria-label={t("PDF zum Vergleich auswählen", "Select PDF to compare")}
        onChange={event => void check(event.target.files?.[0])} />
      <p role="status">{caseText(result)}</p>
    </>}
    <span className="lbl">SHA-256</span><code>{report.fingerprint}</code>
    {report.signer && <><span className="lbl">{t("Signierende Wallet", "Signing wallet")}</span><code>{report.signer}</code></>}
  </details>;
}
