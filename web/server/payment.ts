import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import type { CaseView } from "../shared/model.ts";
import { planAcceptance } from "../../off-chain/dist/index.js";
import type { DB } from "./db.ts";
interface Plan {
  hash: string;
  unsigned: string;
  signed: string | null;
}
export async function plan(db: DB, c: CaseView) {
  if (!c.chain.delivery || !c.digest || c.chain.settlement)
    throw Error("Auszahlung ist für diesen Fall nicht offen.");
  const [prior] = await db.rows<Plan>(
    "SELECT * FROM portal_payment WHERE case_id=$1",
    [c.id],
  );
  if (prior?.signed) return prior;
  const p = await planAcceptance(
    c.chain.delivery,
    c.reference,
    c.digest,
    c.chain.customerKey!,
    c.chain.assessorKey!,
  );
  const [saved] = await db.rows<Plan>(
    `INSERT INTO portal_payment(case_id,hash,unsigned) VALUES($1,$2,$3)
 ON CONFLICT(case_id) DO UPDATE SET hash=EXCLUDED.hash,unsigned=EXCLUDED.unsigned WHERE portal_payment.signed IS NULL RETURNING hash,unsigned,signed`,
    [c.id, p.txHash, p.tx],
  );
  return (
    saved ||
    prior ||
    Promise.reject(Error("Auszahlungsstand geändert. Bitte neu laden."))
  );
}
export async function witnessed(
  db: DB,
  c: CaseView,
  hash: string,
  witness: string,
) {
  const [p] = await db.rows<Plan>(
    "SELECT * FROM portal_payment WHERE case_id=$1 AND hash=$2",
    [c.id, hash],
  );
  if (!p || c.chain.settlement)
    throw Error("Auszahlungsentwurf ist nicht mehr offen.");
  if (p.signed) return { hash, signed: p.signed };
  const fixed = C.FixedTransaction.from_hex(p.unsigned),
    keys = C.TransactionWitnessSet.from_hex(witness).vkeys();
  if (!keys || fixed.transaction_hash().to_hex() !== hash)
    throw Error("Wallet-Signatur fehlt.");
  let ok = false;
  for (let i = 0; i < keys.len(); i++) {
    const w = keys.get(i),
      pk = w.vkey().public_key();
    if (
      pk.hash().to_hex() === c.chain.customerKey &&
      pk.verify(fixed.transaction_hash().to_bytes(), w.signature())
    ) {
      fixed.add_vkey_witness(w);
      ok = true;
      break;
    }
  }
  if (!ok)
    throw Error(
      "Bitte die für diesen Auftrag vereinbarte Kunden-Wallet verwenden.",
    );
  const [out] = await db.rows<{ signed: string }>(
    "UPDATE portal_payment SET signed=COALESCE(signed,$3) WHERE case_id=$1 AND hash=$2 RETURNING signed",
    [c.id, hash, fixed.to_hex()],
  );
  if (!out) throw Error("Auszahlungsentwurf wurde ersetzt.");
  return { hash, signed: out.signed };
}
