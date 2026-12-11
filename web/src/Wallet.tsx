import { t } from "./locale";
import { apiError } from "./api";
import React from "react";
import { Wallet } from "lucide-react";

// CIP-30 browser wallets: the portal prepares a transaction, the wallet signs and sends it.
interface WalletApi {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  signTx(tx: string, partial: boolean): Promise<string>;
  submitTx(tx: string): Promise<string>;
}
type WalletEntry = { name?: string; enable(): Promise<WalletApi> };
type Plan = { hash: string; unsigned: string; signed: string | null };

export function wallets() {
  return Object.entries(
    (window as Window & { cardano?: Record<string, WalletEntry> }).cardano ||
      {},
  ).filter(([, w]) => typeof w?.enable === "function");
}
export const short = (a: string) =>
  a.length > 24 ? a.slice(0, 14) + "…" + a.slice(-6) : a;
export const explorer = (hash: string) =>
  "https://preprod.cexplorer.io/tx/" + hash;

/** Prepare on the server, sign in the wallet, add the signature on the server, send. */
export async function signAndSend(
  key: string,
  plan: (address: string) => Promise<Plan>,
  witness: (hash: string, witness: string) => Promise<{ signed: string }>,
) {
  const entry = wallets().find(([k]) => k === (key || wallets()[0]?.[0]));
  if (!entry)
    throw Error(t("Bitte eine Cardano-Wallet für Preprod im Browser öffnen.", "Open a Cardano Preprod wallet in your browser."));
  const w = await entry[1].enable();
  if ((await w.getNetworkId()) !== 0)
    throw Error(t("Bitte in der Wallet Cardano Preprod wählen.", "Select Cardano Preprod in your wallet."));
  const p = await plan(await w.getChangeAddress());
  const signed =
    p.signed ?? (await witness(p.hash, await w.signTx(p.unsigned, true))).signed;
  const submitted = await w.submitTx(signed).catch(() => {
    throw Error(t("Die Wallet hat die Übermittlung nicht bestätigt. Bitte prüfen Sie zuerst den Transaktionsstatus, bevor Sie erneut signieren.", "The wallet did not confirm submission. Check the transaction status before signing again."));
  });
  if (submitted.toLowerCase() !== p.hash.toLowerCase())
    throw Error(t("Die Wallet hat eine andere Transaktion gemeldet. Bitte den Status prüfen.", "The wallet reported a different transaction. Check the status."));
  return p.hash;
}

export function WalletPick({
  value,
  pick,
}: {
  value: string;
  pick: (v: string) => void;
}) {
  const list = wallets();
  if (!list.length)
    return (
      <p className="lbl note">
        {t("Keine Cardano-Wallet gefunden. Bitte eine Preprod-Wallet wie Lace oder Eternl im Browser öffnen und die Seite neu laden.", "No Cardano wallet found. Open a Preprod wallet such as Lace or Eternl in your browser and reload this page.")}
      </p>
    );
  if (list.length === 1)
    return (
      <div className="check static">
        <Wallet size={18} />
        <span>
          <strong>Wallet {list[0][1].name || list[0][0]}</strong>
          <small>{t("Die Wallet zeigt Betrag und Gebühr vor dem Signieren.", "Your wallet shows the amount and fee before you sign.")}</small>
        </span>
      </div>
    );
  return (
    <label>
      Wallet
      <select
        value={value || list[0][0]}
        onChange={(e) => pick(e.target.value)}
      >
        {list.map(([k, w]) => (
          <option key={k} value={k}>
            {w.name || k}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Download a file with the tab's session, without leaving the page. */
export async function download(url: string, headers: Record<string, string>) {
  const r = await fetch(url, { headers });
  if (!r.ok) {
    const data = await r.json().catch(() => null);
    throw Error(data?.error ? await apiError(data.error) : t("Download fehlgeschlagen.", "Download failed."));
  }
  const name =
    /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") || "")?.[1] ||
    t("Pruefbericht.pdf", "Assessment-report.pdf");
  const href = URL.createObjectURL(await r.blob());
  const a = Object.assign(document.createElement("a"), { href, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}
