import { createHash } from "node:crypto";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { planFunding } from "../../off-chain/dist/index.js";
import type { DB } from "./db.ts";

// Preprod arbitrator named by the project lead on 11.12.2026.
// Mainnet needs its own wallets in PORTAL_ESCROW_ARBITRATOR and PORTAL_ESCROW_ASSESSOR.
const PREPROD_ARBITRATOR =
  "addr_test1qz2xuynak3a4p0fz5f2gh2kjtvx2ntskn4u9sz7q4rl3cxcd8s2g5kfw5u5qvp223prt98llxncqt8t2hnla6w2qwgfq9qqvhc";
const DAY = 24 * 60 * 60 * 1000;
const problem = (message: string, statusCode = 409) =>
  Object.assign(new Error(message), { statusCode });

function keyHash(address: string) {
  try {
    const a = C.Address.from_bech32(address);
    if (a.network_id() !== 0) return null;
    return a.payment_cred()?.to_keyhash()?.to_hex() ?? null;
  } catch {
    return null;
  }
}

export function escrowConfig() {
  const assessor = process.env.PORTAL_ESCROW_ASSESSOR?.trim() || "";
  const arbitrator =
    process.env.PORTAL_ESCROW_ARBITRATOR?.trim() || PREPROD_ARBITRATOR;
  const ada = Number(process.env.PORTAL_ESCROW_ADA || 1000);
  const deliverDays = Number(process.env.PORTAL_ESCROW_DELIVERY_DAYS || 30);
  const acceptDays = Number(process.env.PORTAL_ESCROW_ACCEPT_DAYS || 14);
  const a = keyHash(assessor),
    b = keyHash(arbitrator);
  // The validator needs three different keys. A shared wallet would lock the fee for good.
  const enabled =
    !!a &&
    !!b &&
    a !== b &&
    Number.isFinite(ada) &&
    ada > 0 &&
    deliverDays > 0 &&
    acceptDays > 0;
  return {
    enabled,
    assessor,
    arbitrator,
    lovelace: BigInt(Math.round(ada * 1e6)),
    deliverDays,
    acceptDays,
    keys: { assessor: a, arbitrator: b },
  };
}

type Row = {
  case_id: string;
  reference: string;
  customer: string;
  deliver_by: string;
  accept_by: string;
  lovelace: string;
  hash: string;
  unsigned: string;
  signed: string | null;
  funded: string | null;
};
export type ViewerRole = (
  req: FastifyRequest,
  id: string,
) => Promise<string | null>;

async function onChain(hash: string) {
  const r = await fetch("https://preprod.koios.rest/api/v1/tx_status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _tx_hashes: [hash] }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) return false;
  const [s] = (await r.json()) as { num_confirmations?: number | null }[];
  return (s?.num_confirmations ?? 0) > 0;
}

export async function escrowFunded(db: DB, id: string) {
  const [row] = await db.rows<{ funded: string | null }>(
    "SELECT funded FROM portal_escrow WHERE case_id=$1",
    [id],
  );
  return Boolean(row?.funded);
}

export function escrowRoutes(app: FastifyInstance, db: DB, role: ViewerRole) {
  const caseId = z.string().regex(/^3PA-\d{4}-\d{3,6}$/);
  const read = async (id: string) =>
    (
      await db.rows<Row>("SELECT * FROM portal_escrow WHERE case_id=$1", [id])
    )[0];
  async function view(id: string) {
    const cfg = escrowConfig();
    let row = await read(id);
    if (
      row?.signed &&
      !row.funded &&
      (await onChain(row.hash).catch(() => false))
    ) {
      [row] = await db.rows<Row>(
        "UPDATE portal_escrow SET funded=now() WHERE case_id=$1 AND hash=$2 RETURNING *",
        [id, row.hash],
      );
    }
    return {
      enabled: cfg.enabled,
      ada: Number(cfg.lovelace) / 1e6,
      deliverDays: cfg.deliverDays,
      acceptDays: cfg.acceptDays,
      assessor: cfg.assessor,
      arbitrator: cfg.arbitrator,
      state: row?.funded ? "funded" : row?.signed ? "pending" : "open",
      hash: row?.signed ? row.hash : null,
      deliverBy: row?.signed ? Number(row.deliver_by) : null,
      acceptBy: row?.signed ? Number(row.accept_by) : null,
    };
  }
  async function customer(req: FastifyRequest) {
    const id = caseId.parse((req.params as { id: string }).id);
    const r = await role(req, id);
    if (r !== "customer")
      throw problem("Das Honorar hinterlegt der Kunde dieses Auftrags.", 403);
    return id;
  }

  app.get("/api/assessment/escrow/:id", async (req, reply) => {
    const id = caseId.parse((req.params as { id: string }).id);
    if (!(await role(req, id)))
      return reply.code(404).send({ error: "Auftrag nicht gefunden." });
    return view(id);
  });

  app.post("/api/assessment/escrow/:id/plan", async (req) => {
    const id = await customer(req);
    const cfg = escrowConfig();
    if (!cfg.enabled)
      throw problem("Die Einzahlung ist noch nicht eingerichtet.");
    const prior = await read(id);
    if (prior?.signed)
      return {
        hash: prior.hash,
        unsigned: prior.unsigned,
        signed: prior.signed,
      };
    const { address } = z
      .object({ address: z.string().min(10).max(300) })
      .parse(req.body);
    let customerAddress: string;
    try {
      const a = /^[0-9a-f]+$/i.test(address)
        ? C.Address.from_hex(address)
        : C.Address.from_bech32(address);
      customerAddress = a.to_bech32(undefined);
    } catch {
      throw problem("Die Wallet-Adresse ist ungültig.");
    }
    const key = keyHash(customerAddress);
    if (!key) throw problem("Bitte in der Wallet Cardano Preprod wählen.");
    if (key === cfg.keys.assessor || key === cfg.keys.arbitrator)
      throw problem(
        "Diese Wallet gehört zu XPORTAL. Bitte eine eigene Kunden-Wallet verwenden.",
      );
    const reference = createHash("sha256")
      .update("xportal-assessment:" + id)
      .digest("hex");
    const deliverBy = Date.now() + cfg.deliverDays * DAY;
    const acceptBy = deliverBy + cfg.acceptDays * DAY;
    let built: { tx: string; txHash: string };
    try {
      built = await planFunding({
        reference,
        customer: customerAddress,
        assessor: cfg.assessor,
        arbitrator: cfg.arbitrator,
        deliverBy,
        acceptBy,
        lovelace: cfg.lovelace,
      });
    } catch (e) {
      req.log.warn({ err: e }, "escrow plan failed");
      throw problem(
        "Die Einzahlung konnte nicht vorbereitet werden. Reicht das Guthaben der Wallet für " +
          Number(cfg.lovelace) / 1e6 +
          " tADA und die Gebühr?",
      );
    }
    const [saved] = await db.rows<Row>(
      `INSERT INTO portal_escrow(case_id,reference,customer,deliver_by,accept_by,lovelace,hash,unsigned)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT(case_id) DO UPDATE SET customer=EXCLUDED.customer,deliver_by=EXCLUDED.deliver_by,
         accept_by=EXCLUDED.accept_by,lovelace=EXCLUDED.lovelace,hash=EXCLUDED.hash,unsigned=EXCLUDED.unsigned
       WHERE portal_escrow.signed IS NULL RETURNING *`,
      [
        id,
        reference,
        customerAddress,
        String(deliverBy),
        String(acceptBy),
        String(cfg.lovelace),
        built.txHash,
        built.tx,
      ],
    );
    if (!saved) throw problem("Die Einzahlung läuft bereits. Bitte neu laden.");
    return { hash: saved.hash, unsigned: saved.unsigned, signed: null };
  });

  app.post("/api/assessment/escrow/:id/witness", async (req) => {
    const id = await customer(req);
    const { hash, witness } = z
      .object({
        hash: z.string().regex(/^[0-9a-f]{64}$/),
        witness: z.string().regex(/^[0-9a-f]+$/i),
      })
      .parse(req.body);
    const row = await read(id);
    if (!row || row.hash !== hash)
      throw problem("Der Einzahlungsentwurf ist nicht mehr aktuell.");
    if (row.signed) return { hash, signed: row.signed };
    const fixed = C.FixedTransaction.from_hex(row.unsigned),
      keys = C.TransactionWitnessSet.from_hex(witness).vkeys();
    const expected = keyHash(row.customer);
    let ok = false;
    for (let i = 0; keys && i < keys.len(); i++) {
      const w = keys.get(i),
        pk = w.vkey().public_key();
      if (
        pk.hash().to_hex() === expected &&
        pk.verify(fixed.transaction_hash().to_bytes(), w.signature())
      ) {
        fixed.add_vkey_witness(w);
        ok = true;
      }
    }
    if (!ok) throw problem("Die Wallet-Signatur fehlt.");
    const [out] = await db.rows<{ signed: string }>(
      "UPDATE portal_escrow SET signed=COALESCE(signed,$3) WHERE case_id=$1 AND hash=$2 RETURNING signed",
      [id, hash, fixed.to_hex()],
    );
    if (!out) throw problem("Der Einzahlungsentwurf wurde ersetzt.");
    return { hash, signed: out.signed };
  });

  app.post("/api/assessment/escrow/:id/confirm", async (req) => {
    const id = await customer(req);
    return view(id);
  });
}
