import type { FastifyInstance, FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { billing } from "./invoice-config.ts";
import { findInvoice, invoiceForCustomer, invoiceRoutes, requireCardano, type Access } from "./invoices.ts";
import { planTransfer } from "../../off-chain/dist/index.js";
import type { DB } from "./db.ts";
import type { CaseApi } from "./assessor.ts";
import { addWitness, expiredUnconfirmed, onChain, preprodAddress, problem } from "./wallet.ts";

// The customer pays the fee with a plain transfer when downloading the report PDF.
// Preprod account named by the project lead on 11.12.2026; mainnet sets PORTAL_FEE_ADDRESS.
const PREPROD_FEE_ADDRESS =
  "addr_test1qz2xuynak3a4p0fz5f2gh2kjtvx2ntskn4u9sz7q4rl3cxcd8s2g5kfw5u5qvp223prt98llxncqt8t2hnla6w2qwgfq9qqvhc";

export function feeConfig() {
  const address = process.env.PORTAL_FEE_ADDRESS?.trim() || PREPROD_FEE_ADDRESS;
  const ada = Number(process.env.PORTAL_FEE_ADA || 1000);
  const micro = Math.round(ada * 1e6);
  if (!preprodAddress(address) || !Number.isSafeInteger(micro) || micro < 1 || micro / 1e6 !== ada)
    throw problem("Das Honorar ist ungültig konfiguriert.", 503);
  return {
    enabled: true,
    address,
    ada,
    lovelace: BigInt(micro),
  };
}

type Row = {
  case_id: string;
  payer: string;
  lovelace: string;
  hash: string;
  unsigned: string;
  signed: string | null;
  signed_at: string | null;
  paid: string | null;
};
// Minimum delay before checking actual transaction expiry.
export const RETRY = "5 minutes";
export const fresh = (signedAt: string | null) =>
  !!signedAt && Date.now() - new Date(signedAt).getTime() < 5 * 60 * 1000;
export const caseIdSchema = z.string().regex(/^3PA-\d{4}-\d{3,6}$/);

export function feeRoutes(app: FastifyInstance, db: DB, cases: CaseApi) {
  invoiceRoutes(app,db,cases);
  const read = async (id: string) =>
    (await db.rows<Row>("SELECT * FROM portal_fee WHERE case_id=$1", [id]))[0];
  async function view({id,data}:{id:string;data:Access}) {
    const quote=billing()?.quote ?? null;
    const invoice=await invoiceForCustomer(db,data);
    const cardano=quote?.test!==false && !invoice;
    const cfg = feeConfig();
    let row = cardano ? await read(id) : undefined;
    if (row?.signed && !row.paid && (await onChain(row.hash).catch(() => false)))
      [row] = await db.rows<Row>(
        "UPDATE portal_fee SET paid=COALESCE(paid,clock_timestamp()) WHERE case_id=$1 AND hash=$2 RETURNING *",
        [id, row.hash],
      );
    const pending = row?.signed && !row.paid && (fresh(row.signed_at) ||
      !await expiredUnconfirmed(row.unsigned, row.hash).catch(() => false));
    return {
      enabled: cfg.enabled, quote, invoice, cardano,
      ada: row ? Number(row.lovelace) / 1e6 : cfg.ada,
      address: cfg.address,
      state: invoice ? (invoice.paid ? 'paid' : 'invoice') : row?.paid
        ? "paid"
        : pending
          ? "pending"
          : "open",
      hash: row?.signed ? row.hash : null,
    };
  }
  async function role(req: FastifyRequest) {
    const id = caseIdSchema.parse((req.params as { id: string }).id);
    const data = await cases<Access>(req,"/cases/"+id);
    if(data.case.id!==id)throw problem("Fall nicht gefunden.",404);
    return { id, data, role: data.viewer?.case_role ?? null, step: data.case?.process?.step };
  }
  async function customer(req: FastifyRequest) {
    const { id, role: r, step } = await role(req);
    if (r !== "customer")
      throw problem("Das Honorar überweist der Kunde dieses Auftrags.", 403);
    if (step !== "bericht_uebermittelt" && step !== "abgeschlossen")
      throw problem("Der Bericht ist noch nicht übermittelt.");
    if(billing()?.quote.test===false || await findInvoice(db,id))
      throw problem("Für diesen Auftrag ist bereits eine Zahlungsart festgelegt.");
    return id;
  }

  app.get("/api/assessment/fee/:id", async (req) => view(await role(req)));

  app.post("/api/assessment/fee/:id/plan", async (req) => {
    const id = await customer(req);
    const cfg = feeConfig();
    if (!cfg.enabled) throw problem("Die Überweisung ist noch nicht eingerichtet.");
    const [report] = await db.rows<{ case_id: string }>(
      "SELECT case_id FROM portal_report WHERE case_id=$1 AND anchored IS NOT NULL",
      [id],
    );
    if (!report) throw problem("Der Bericht ist noch nicht freigegeben.");
    const prior = await read(id);
    if (prior?.paid) throw problem("Das Honorar ist bereits überwiesen.");
    if (prior?.signed && (fresh(prior.signed_at) ||
        !await expiredUnconfirmed(prior.unsigned, prior.hash)))
      return { hash: prior.hash, unsigned: prior.unsigned, signed: prior.signed };
    const { address } = z
      .object({ address: z.string().min(10).max(300) })
      .parse(req.body);
    const payer = preprodAddress(address);
    if (!payer) throw problem("Bitte in der Wallet Cardano Preprod wählen.");
    let built: { tx: string; txHash: string };
    try {
      built = await planTransfer(payer.address, cfg.address, cfg.lovelace, [
        // Distinct payments even for two simultaneous orders from the same wallet.
        "XPORTAL Assessment " + randomUUID(),
      ]);
    } catch (e) {
      req.log.warn({ err: e }, "fee plan failed");
      throw problem(
        "Die Überweisung konnte nicht vorbereitet werden. Reicht das Guthaben der Wallet für " +
          cfg.ada +
          " tADA und die Gebühr?",
      );
    }
    const [saved] = await db.transaction(async tx=>{
      await requireCardano(tx,id);
      return tx.rows<Row>(
      `INSERT INTO portal_fee(case_id,payer,lovelace,hash,unsigned) VALUES($1,$2,$3,$4,$5)
       ON CONFLICT(case_id) DO UPDATE SET payer=EXCLUDED.payer,lovelace=EXCLUDED.lovelace,
         hash=EXCLUDED.hash,unsigned=EXCLUDED.unsigned,signed=NULL,signed_at=NULL
       WHERE portal_fee.paid IS NULL AND (portal_fee.signed IS NULL
         OR (portal_fee.hash=$6 AND portal_fee.signed_at < now() - interval '${RETRY}')) RETURNING *`,
      [id, payer.address, String(cfg.lovelace), built.txHash, built.tx, prior?.hash ?? null],
    );
    });
    if (!saved) throw problem("Die Überweisung läuft bereits. Bitte neu laden.");
    return { hash: saved.hash, unsigned: saved.unsigned, signed: null };
  });

  app.post("/api/assessment/fee/:id/witness", async (req) => {
    const id = await customer(req);
    const { hash, witness } = z
      .object({
        hash: z.string().regex(/^[0-9a-f]{64}$/),
        witness: z.string().regex(/^[0-9a-f]+$/i),
      })
      .parse(req.body);
    const row = await read(id);
    if (!row || row.hash !== hash)
      throw problem("Der Überweisungsentwurf ist nicht mehr aktuell.");
    if (row.signed) return { hash, signed: row.signed };
    const signed = addWitness(row.unsigned, witness, preprodAddress(row.payer)!.key);
    const [out] = await db.transaction(async tx=>{
      await requireCardano(tx,id);
      return tx.rows<{ signed: string }>(
      "UPDATE portal_fee SET signed=COALESCE(signed,$3),signed_at=COALESCE(signed_at,clock_timestamp()) WHERE case_id=$1 AND hash=$2 RETURNING signed",
      [id, hash, signed],
    );
    });
    if (!out) throw problem("Der Überweisungsentwurf wurde ersetzt.");
    return { hash, signed: out.signed };
  });
}
