import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import type { CaseView, Chain } from "../shared/model.ts";
export const scriptAddress =
  "addr_test1wpmlnyfz00u4zaadydmaza86xprjk5q7cu3p63tnplqg0zqwx3lqn";
type Field = { fields?: Field[]; bytes?: string };
type IO = {
  payment_addr: { bech32: string };
  tx_hash: string;
  tx_index: number;
  value: string;
  inline_datum?: { value: { fields: Field[] } };
};
type RecordTx = {
  tx_hash: string;
  block_hash: string;
  inputs: IO[];
  outputs: IO[];
};
export type Stage = "funding" | "delivery" | "settlement";
async function query<T>(endpoint: string, body: object): Promise<T> {
  const r = await fetch("https://preprod.koios.rest/api/v1/" + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error("Preprod-Abfrage derzeit nicht verfügbar.");
  return r.json() as Promise<T>;
}
export async function confirmed(
  c: CaseView,
  stage: Stage,
  hash: string,
): Promise<Chain> {
  if (!c.chain.assessorKey || !c.chain.customerKey)
    throw new Error("Für diesen Auftrag sind keine Test-Wallets vereinbart.");
  if (c.chain[stage] && c.chain[stage] !== hash)
    throw new Error("Für diesen Schritt ist bereits ein Beleg registriert.");
  const body = { _tx_hashes: [hash] };
  const [[tx], [raw]] = await Promise.all([
    query<RecordTx[]>("tx_info", { ...body, _inputs: true, _scripts: true }),
    query<{ tx_hash: string; block_hash: string; cbor: string }[]>(
      "tx_cbor",
      body,
    ),
  ]);
  if (
    !tx ||
    !raw ||
    tx.tx_hash !== hash ||
    !tx.block_hash ||
    raw.block_hash !== tx.block_hash ||
    C.FixedTransaction.from_hex(raw.cbor).transaction_hash().to_hex() !== hash
  )
    throw new Error("Transaktion noch nicht bestätigt.");
  const signed = C.Transaction.from_hex(raw.cbor);
  const signers = signed.body().required_signers();
  const signer =
    stage === "delivery" ? c.chain.assessorKey : c.chain.customerKey;
  if (
    !signed.is_valid() ||
    !signers?.contains(C.Ed25519KeyHash.from_hex(signer))
  )
    throw new Error("Gültige Signatur der vereinbarten Wallet fehlt.");
  const isOrder = (o: IO, digest: string | null) => {
    const f = o.inline_datum?.value.fields;
    return (
      o.payment_addr.bech32 === scriptAddress &&
      o.value === "5000000" &&
      f?.[0]?.bytes === c.reference &&
      f?.[1]?.fields?.[0]?.fields?.[0]?.bytes === c.chain.customerKey &&
      f?.[2]?.fields?.[0]?.fields?.[0]?.bytes === c.chain.assessorKey &&
      f?.[6]?.bytes === digest
    );
  };
  if (stage === "funding" && !tx.outputs.some((o) => isOrder(o, "")))
    throw new Error("Einzahlung passt nicht zum Auftrag.");
  if (
    stage === "delivery" &&
    (!c.digest ||
      !tx.inputs.some((i) => i.tx_hash === c.chain.funding && isOrder(i, "")) ||
      !tx.outputs.some((o) => isOrder(o, c.digest)))
  )
    throw new Error(
      "Lieferung passt nicht zur Einzahlung und zur freigegebenen PDF.",
    );
  if (
    stage === "settlement" &&
    (!c.chain.delivery ||
      !tx.inputs.some(
        (i) => i.tx_hash === c.chain.delivery && isOrder(i, c.digest),
      ) ||
      !tx.outputs.some(
        (o) =>
          o.value === "5000000" &&
          C.Address.from_bech32(o.payment_addr.bech32)
            .payment_cred()
            ?.to_keyhash()
            ?.to_hex() === c.chain.assessorKey,
      ))
  )
    throw new Error("Auszahlung passt nicht zur Lieferung.");
  return { ...c.chain, [stage]: hash };
}
