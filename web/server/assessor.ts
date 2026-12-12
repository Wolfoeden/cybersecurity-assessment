import { offerFee } from "../shared/offer-fee.ts";
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { planAnchor } from "../../off-chain/dist/index.js";
import type { DB } from "./db.ts";
import { reportPaid } from "./invoices.ts";
import { billing } from "./invoice-config.ts";
import { caseIdSchema, feeConfig, fresh, RETRY } from "./fee.ts";
import { reportPdf, type ReleasedReport } from "./report-pdf.ts";
import { reportLanguage } from "./report-locale.ts";
import { addWitness, expiredUnconfirmed, onChain, preprodAddress, problem } from "./wallet.ts";

/** A call to the XPORTAL case API with the signed-in user's session. GET without body. */
export type CaseApi = <T = Record<string, any>>(
  req: FastifyRequest,
  route: string,
  body?: Record<string, unknown>,
  orderHeaders?: Record<string,string>,
) => Promise<T>;

type Case = Record<string, any> & {
  id: string;
  revision: number;
  process: { step: string };
};
type Result = { case: Case; viewer: { case_role?: string; tenant_id?: string } };
type Stored = {
  case_id: string;
  report_id: string;
  pdf: Buffer | Uint8Array;
  fingerprint: string;
  signer: string | null;
  hash: string | null;
  unsigned: string | null;
  signed: string | null;
  signed_at: string | null;
  anchored: string | null;
};

// The assessor's portal steps. Each one chains the existing case API actions,
// including their customer preview, so the assessor needs one click.
export function assessorRoutes(app: FastifyInstance, db: DB, cases: CaseApi) {
  const read = (req: FastifyRequest, id: string) =>
    cases<Result>(req, "/cases/" + id);
  const post = (req: FastifyRequest, id: string, path: string, body: object) =>
    cases<Result>(req, "/cases/" + id + "/" + path, body as Record<string, unknown>);
  async function gated(req: FastifyRequest, c: Case, path: string, payload: object) {
    const preview = await cases<{ preview_token: string; revision: number }>(
      req,
      "/cases/" + c.id + "/gate-preview",
      { path, payload, expected_revision: c.revision },
    );
    return post(req, c.id, path, {
      ...payload,
      expected_revision: preview.revision,
      preview_token: preview.preview_token,
    });
  }
  async function senior(req: FastifyRequest) {
    const id = caseIdSchema.parse((req.params as { id: string }).id);
    let r = await read(req, id).catch((error: unknown) => {
      if ((error as { statusCode?: number }).statusCode === 404) return null;
      throw error;
    });
    // New requests sit in the intake queue until a senior takes them.
    if (!r)
      r = await cases<Result>(req, "/cases/" + id + "/claim", {});
    if (r.viewer.case_role !== "senior")
      throw problem("Diesen Auftrag bearbeitet der zuständige Senior Assessor.", 403);
    return r.case;
  }

  // 1. Scope festlegen und als Angebot an den Kunden senden.
  app.post("/api/assessment/offer/:id", async (req) => {
    const f = z
      .object({
        scope: z.string().trim().min(10).max(4000),
        exclusions: z.string().trim().max(4000).default(""),
        deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        message: z.string().trim().max(1500).default(""),
      })
      .parse(req.body);
    const quote=billing()?.quote;
    let c = await senior(req);
    if (c.process.step === "auftrag_eingegangen")
      c = (await gated(req, c, "process/confirm-order", { order_deadline: f.deadline })).case;
    if (c.scope_review_status === "zur_kundenpruefung")
      c = (await post(req, c.id, "scope/withdraw-send", { expected_revision: c.revision })).case;
    if (!["entwurf", "aenderung_angefordert"].includes(c.scope_review_status))
      throw problem("Der Kunde hat den Prüfumfang bereits bestätigt.");
    if (c.customer_scope_input && !c.customer_scope_input.reviewed_at)
      c = (await post(req, c.id, "scope/review-customer-input", { fields: [], expected_revision: c.revision })).case;
    const changes = Object.fromEntries(
      Object.entries({ scope: f.scope, exclusions: f.exclusions }).filter(
        ([k, v]) => String(c[k] ?? "").trim() !== v,
      ),
    );
    if (Object.keys(changes).length)
      c = (await post(req, c.id, "scope", { changes, expected_revision: c.revision })).case;
    const fee = feeConfig();
    const message = [
      f.message,
      offerFee(quote,fee.ada),
    ]
      .filter(Boolean)
      .join("\n\n");
    const open = (c.scope_feedback ?? []).some((x: { status: string }) => x.status === "offen");
    // publish_questions: the questions appear as soon as the customer accepts this offer.
    return open
      ? gated(req, c, "scope/resolve-feedback", {
          resolution: message || "Prüfumfang überarbeitet.",
          publish_questions: true,
        })
      : gated(req, c, "scope/send-to-customer", { message, publish_questions: true });
  });

  // Fälle, die der Kunde vor dieser Version angenommen hat: Fragen nachträglich freigeben.
  app.post("/api/assessment/publish/:id", async (req) => {
    const c = await senior(req);
    if (c.scope_review_status !== "kundenbestaetigt")
      throw problem("Der Kunde hat das Angebot noch nicht bestätigt.");
    const defaults = (c.questionnaire_defaults ?? []) as {
      id: string;
      required: boolean;
      reason: string | null;
    }[];
    let ids = defaults.filter((q) => q.required || q.reason).map((q) => q.id);
    if (!ids.length)
      ids = (c.criteria ?? []).flatMap((k: { subquestions?: { id: string }[] }) =>
        (k.subquestions ?? []).map((q) => q.id),
      );
    if (!ids.length) throw problem("Zu diesem Prüfumfang gibt es keine Fragen.");
    return gated(req, c, "scope/approve-and-publish", { question_ids: ids });
  });

  // 3. Bericht freigeben: PDF ablegen. Den Fingerprint verankert der Prüfer mit seiner Wallet.
  const stored = async (id: string) =>
    (await db.rows<Stored>("SELECT * FROM portal_report WHERE case_id=$1", [id]))[0];
  async function anchorView(id: string) {
    let row = await stored(id);
    if (!row) return { report: null };
    if (row.signed && !row.anchored && (await onChain(row.hash!).catch(() => false)))
      [row] = await db.rows<Stored>(
        "UPDATE portal_report SET anchored=COALESCE(anchored,clock_timestamp()) WHERE case_id=$1 AND hash=$2 RETURNING *",
        [id, row.hash],
      );
    const sent = row.anchored || (row.signed && (fresh(row.signed_at) ||
      !await expiredUnconfirmed(row.unsigned!, row.hash!).catch(() => false)));
    return {
      report: {
        id: row.report_id,
        fingerprint: row.fingerprint,
        signer: sent ? row.signer : null,
        hash: sent ? row.hash : null,
        state: row.anchored ? "anchored" : sent ? "pending" : "open",
      },
    };
  }

  app.post("/api/assessment/release/:id", async (req) => {
    let c = await senior(req);
    if (c.process.step === "senior_pruefung")
      c = (
        await post(req, c.id, "process/senior-decision", {
          decision: "freigeben",
          reason: "Bericht fachlich geprüft und freigegeben.",
          expected_revision: c.revision,
        })
      ).case;
    const report = (c.reports ?? []).at(-1) as ReleasedReport | undefined;
    if (
      !report ||
      !["freigegeben", "bericht_uebermittelt", "abgeschlossen"].includes(c.process.step)
    )
      throw problem("Es gibt noch keinen freigegebenen Bericht.");
    const prior = await stored(c.id);
    if (prior?.signed && prior.report_id !== report.id)
      throw problem("Der signierte Bericht gehört zu einer anderen Version.");
    if (!prior || (prior.report_id !== report.id && !prior.signed)) {
      const pdf = await reportPdf(c.id, report, reportLanguage(req));
      const fingerprint = createHash("sha256").update(pdf).digest("hex");
      await db.rows(
        `INSERT INTO portal_report(case_id,report_id,pdf,fingerprint) VALUES($1,$2,$3,$4)
         ON CONFLICT(case_id) DO UPDATE SET report_id=EXCLUDED.report_id,pdf=EXCLUDED.pdf,
           fingerprint=EXCLUDED.fingerprint,created=clock_timestamp(),signer=NULL,hash=NULL,unsigned=NULL
         WHERE portal_report.signed IS NULL
           AND portal_report.report_id IS DISTINCT FROM EXCLUDED.report_id`,
        [c.id, report.id, pdf, fingerprint],
      );
    }
    return anchorView(c.id);
  });

  app.post("/api/assessment/release/:id/plan", async (req) => {
    const c = await senior(req);
    const row = await stored(c.id);
    if (!row) throw problem("Bitte zuerst den Bericht freigeben.");
    if (row.report_id !== c.reports?.at(-1)?.id)
      throw problem("Die Berichtsversion wurde geändert. Bitte neu laden.");
    if (row.anchored) throw problem("Der Fingerprint ist bereits verankert.");
    if (row.signed && (fresh(row.signed_at) ||
        !await expiredUnconfirmed(row.unsigned!, row.hash!)))
      return { hash: row.hash, unsigned: row.unsigned, signed: row.signed };
    const { address } = z.object({ address: z.string().min(10).max(300) }).parse(req.body);
    const signer = preprodAddress(address);
    if (!signer) throw problem("Bitte in der Wallet Cardano Preprod wählen.");
    let built: { tx: string; txHash: string };
    try {
      built = await planAnchor(signer.address, [
        "XPORTAL PDF SHA-256",
        row.fingerprint,
      ]);
    } catch (e) {
      req.log.warn({ err: e }, "anchor plan failed");
      throw problem("Die Verankerung konnte nicht vorbereitet werden. Hat die Wallet etwas tADA für die Gebühr?");
    }
    const [saved] = await db.rows<Stored>(
      `UPDATE portal_report SET signer=$2,hash=$3,unsigned=$4,signed=NULL,signed_at=NULL
       WHERE case_id=$1 AND anchored IS NULL AND report_id=$5 AND fingerprint=$6
         AND (signed IS NULL OR (hash=$7 AND signed_at < now() - interval '${RETRY}')) RETURNING *`,
      [c.id, signer.address, built.txHash, built.tx, row.report_id, row.fingerprint, row.hash],
    );
    if (!saved) throw problem("Die Verankerung läuft bereits. Bitte neu laden.");
    return { hash: saved.hash, unsigned: saved.unsigned, signed: null };
  });

  app.post("/api/assessment/release/:id/witness", async (req) => {
    const c = await senior(req);
    const { hash, witness } = z
      .object({
        hash: z.string().regex(/^[0-9a-f]{64}$/),
        witness: z.string().regex(/^[0-9a-f]+$/i),
      })
      .parse(req.body);
    const row = await stored(c.id);
    if (!row || row.report_id !== c.reports?.at(-1)?.id || row.hash !== hash || !row.unsigned || !row.signer)
      throw problem("Der Entwurf ist nicht mehr aktuell. Bitte neu laden.");
    if (row.signed) return { hash, signed: row.signed };
    const signed = addWitness(row.unsigned, witness, preprodAddress(row.signer)!.key);
    const [out] = await db.rows<{ signed: string }>(
      "UPDATE portal_report SET signed=COALESCE(signed,$3),signed_at=COALESCE(signed_at,clock_timestamp()) WHERE case_id=$1 AND hash=$2 RETURNING signed",
      [c.id, hash, signed],
    );
    if (!out) throw problem("Der Entwurf wurde ersetzt. Bitte neu laden.");
    return { hash, signed: out.signed };
  });

  // Nach dem Signieren: Bericht an den Kunden übermitteln.
  app.post("/api/assessment/release/:id/deliver", async (req) => {
    const c = await senior(req);
    const { report } = await anchorView(c.id);
    if (report?.state !== "anchored" || !report.hash || report.id !== c.reports?.at(-1)?.id)
      throw problem("Cardano muss den Fingerprint der aktuellen PDF zuerst bestätigen.");
    if (c.process.step === "freigegeben") return gated(req, c, "process/deliver-report", {});
    return read(req, c.id);
  });

  app.get("/api/assessment/release/:id", async (req) => {
    const id = caseIdSchema.parse((req.params as { id: string }).id);
    await read(req, id);
    return anchorView(id);
  });

  // Download: Kunden nach der Überweisung, Prüfteam jederzeit.
  const transfers = new WeakMap<FastifyRequest, [string,string,string]>();
  const logAccess = (params: [string,string,string], action: "requested"|"sent") =>
    db.rows("INSERT INTO portal_report_access(tenant_id,case_id,report_id,action) VALUES($1,$2,$3,$4)", [...params,action]);
  app.get("/api/assessment/report/:id", {
    async onResponse(req, reply) {
      const transfer = transfers.get(req);
      if (transfer && reply.statusCode === 200)
        await logAccess(transfer, "sent");
    },
  }, async (req, reply) => {
    const id = caseIdSchema.parse((req.params as { id: string }).id);
    const r = await read(req, id);
    if (r.case.id !== id || !["customer","junior","senior","team"].includes(r.viewer?.case_role ?? ""))
      throw problem("Für Ihre Rolle gesperrt.", 403);
    const row = await stored(id);
    if (!row) throw problem("Der Bericht ist noch nicht freigegeben.", 404);
    if (createHash("sha256").update(row.pdf).digest("hex") !== row.fingerprint)
      throw problem("Die PDF stimmt nicht mit ihrem Fingerprint überein.");
    if (r.viewer.case_role === "customer") {
      if (!["bericht_uebermittelt", "abgeschlossen"].includes(r.case.process.step))
        throw problem("Der Bericht ist noch nicht übermittelt.", 404);
      if (!row.anchored) throw problem("Die Bestätigung des PDF-Fingerprints steht noch aus.");
      if (row.report_id !== r.case.reports?.at(-1)?.id)
        throw problem("Die Berichtsversion wurde geändert. Bitte neu laden.");
      if (!(await reportPaid(db,id,r,row)))
        throw problem("Bitte zuerst das Honorar überweisen.", 402);
      if (!r.viewer.tenant_id || (r.case.tenant_id && r.case.tenant_id !== r.viewer.tenant_id))
        throw problem("Für Ihre Rolle gesperrt.", 403);
      if (req.method === "GET") {
        const transfer: [string,string,string] = [r.viewer.tenant_id,id,row.report_id];
        await logAccess(transfer, "requested");
        // Fastify runs onResponse on both 'finish' and 'error'. Mark only a
        // successful finish, before the Fastify listener reads the marker.
        reply.raw.prependOnceListener("finish", () => transfers.set(req, transfer));
      }
    }
    return reply
      .type("application/pdf")
      .header("Cache-Control", "private, no-store")
      .header(
        "Content-Disposition",
        `attachment; filename="XPORTAL-Pruefbericht-${id}-${row.report_id}.pdf"`,
      )
      .send(Buffer.from(row.pdf));
  });
}
