import { offerFee, withoutFeeLine } from "../shared/offer-fee";
import { FeeLabel, InvoicePayment } from "./Invoices";
import { catalog } from "./catalog";
import { ReportSummary } from "./ReportSummary";
import { ReportFinding } from "./ReportFinding";
import { AssessmentHeading, AssessmentList } from "./AssessmentList";
import { caseText } from "./caseText";
import { t } from "./locale";
import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CircleSlash,
  Clock,
  Download,
  FileText,
  MessageSquare,
  Paperclip,
  Plus,
  X,
  UserRound,
  Wallet,
} from "lucide-react";
import { PdfProof } from "./PdfProof";
import { Questionnaire } from "./Questionnaire";
import { ThirdPartyIntake, type ThirdPartyRequest, type ThirdPartyTerms } from "./ThirdPartyIntake";
import {
  download,
  explorer,
  short,
  signAndSend,
  wallets,
  WalletPick,
} from "./Wallet";
import type { CaseView } from "../shared/model";
import { api, message, portalHeaders } from "./api";
import type {
  Anchor,
  CaseRecord,
  Fee,
  CaseResult,
  Participant,
  Summary,
  Task,
  WorkItem,
} from "./caseTypes";

const PHASES = ["Auftrag", "Bestätigung", "Fragen", "Prüfung", "Bericht"];
const AHEAD = [
  "Ansprechperson benennen",
  "Prüfumfang lesen und bestätigen",
  "Fragen beantworten, Nachweise anfügen",
  "Prüfteam bewertet, Sie prüfen die Fakten",
  "Bericht erhalten und zur Kenntnis nehmen",
];
const CHOICES = ["Ja", "Teilweise", "Nein", "Unbekannt", "Nicht anwendbar"];
const pilotNote = () => t(
  "Ihre Angaben und Nachweise werden verschlüsselt gespeichert. Die fachliche Freigabe erteilt der zuständige Senior. Die Kenntnisnahme wird in der Prüfspur protokolliert.",
  "Your details and evidence are encrypted in storage. The assigned Senior Assessor gives final approval. Your acknowledgement is recorded in the audit trail.",
);

type Body = Record<string, unknown> | FormData;
type Send = (suffix: string, body?: Body) => Promise<CaseResult>;
type Act = (work: () => Promise<unknown>, done?: string) => Promise<void>;
type Step =
  | "stopped"
  | "participants"
  | "scope"
  | "questions"
  | "work"
  | "facts"
  | "report"
  | "input"
  | "waiting";

export function editableTask(task: Task) {
  return ["veröffentlicht", "in Bearbeitung", "erneute Rückfrage"].includes(
    task.status,
  );
}
export function withRevision(body: Body, revision: number) {
  if (!(body instanceof FormData))
    return { ...body, expected_revision: revision };
  body.set("expected_revision", String(revision));
  return body;
}
export function personName(v: string | { name: string } | null | undefined) {
  return typeof v === "string" ? v : v?.name || "";
}
function openWork(c: CaseRecord) {
  return (c.work_items ?? []).filter(
    (w) =>
      !w.needs_review &&
      ["Offen", "In Bearbeitung", "Nacharbeit"].includes(w.status),
  );
}
function stepOf(c: CaseRecord): Step {
  const s = c.process?.step;
  if (s === "gestoppt") return "stopped";
  if (c.questionnaire_prepared && c.scope_review_status === "zur_kundenpruefung") return "scope";
  if (s === "beteiligte") return "participants";
  if (c.scope_review_status === "zur_kundenpruefung") return "scope";
  if (openWork(c).length) return "work";
  if ((c.tasks ?? []).some(editableTask)) return "questions";
  if (s === "faktenpruefung" && c.draft) return "facts";
  if (c.reports?.length) return "report";
  if (c.customer_input_editable) return "input";
  return "waiting";
}
function phaseOf(c: CaseRecord, step: Step) {
  if (step === "input") return 0;
  if (step === "scope") return 1;
  if (c.intake_input?.version === 4 && step === "waiting" && c.tasks?.length &&
    c.tasks.every(task => ["eingereicht", "abgeschlossen"].includes(task.status))) return 3;
  switch (c.process?.step) {
    case "auftrag_eingegangen":
    case "beteiligte":
      return 0;
    case "erhebung":
      return c.criteria?.length ? 2 : 1;
    case "bericht_uebermittelt":
      return 4;
    case "abgeschlossen":
      return 5;
    default:
      return 3;
  }
}
function banner(step: Step, c: CaseRecord) {
  const [who = "", what = ""] = (c.process?.waiting_for || "").split(" · ");
  const yours = (text: string) => ({
    mine: true,
    label: t("Nächster Schritt · Sie sind dran", "Next step · Your turn"),
    text,
  });
  if (step === "participants")
    return yours(t("Ansprechperson für die Prüfung benennen", "Add a contact for this assessment"));
  if (step === "input") return { mine: false, label: t("Beim Prüfteam", "With the assessment team"), text: t("Ihr Prüfer bereitet den Fragebogen vor", "Your assessor is preparing the questionnaire") };
  if (step === "scope") return yours(c.questionnaire_prepared ? t("Angaben bestätigen und Fragebogen starten", "Confirm your details and start the questionnaire") : t("Angebot mit Prüfumfang annehmen", "Accept the offer and scope"));
  if (step === "work") {
    const items = openWork(c);
    if (items.length > 1) return yours(items.length + t(" Anfragen des Prüfteams bearbeiten", " requests from the assessment team"));
    return yours(items[0].type === "evidence_request" ? t("Angeforderten Nachweis einreichen", "Submit the requested evidence") : t("Rückfrage des Prüfteams beantworten", "Answer the assessment team’s question"));
  }
  if (step === "facts")
    return yours(t("Feststellungen auf sachliche Richtigkeit prüfen", "Check the findings for factual accuracy"));
  if (step === "report" && c.process?.step === "bericht_uebermittelt")
    return yours(t("Bericht lesen und als PDF herunterladen", "Read the report and download the PDF"));
  if (step === "report")
    return {
      mine: false,
      label: t("Abgeschlossen", "Completed"),
      text: t("Ihr Bericht liegt vor", "Your report is ready"),
    };
  if (step === "stopped")
    return { mine: false, label: t("Gestoppt", "Stopped"), text: t("Der Auftrag ruht", "Assessment on hold") };
  if (who === "Wartet auf Kunde") return yours(catalog(what));
  return {
    mine: false,
    label:
      who === "Wartet auf Administration"
        ? t("Im Moment bei XPORTAL", "With XPORTAL")
        : t("Im Moment beim Prüfteam", "With the assessment team"),
    text: catalog(what || c.process?.label) || t("Ihr Auftrag wird bearbeitet", "Your assessment is in progress"),
  };
}

export function CustomerCase({
  result,
  endpoint,
  setResult,
}: {
  result: CaseResult;
  endpoint: (path: string) => string;
  setResult: (v: CaseResult) => void;
}) {
  const latest = useRef(result);
  if (
    result.case.id !== latest.current.case.id ||
    result.case.revision > latest.current.case.revision
  )
    latest.current = result;
  const [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [notice, inform] = useState(""),
    [asking, ask] = useState(false);
  const [startedCase, startQuestions] = useState("");
  const c = result.case;
  const acked = Boolean(c.pilot_ack?.[result.viewer.id]);
  const step = stepOf(c);
  const phase = phaseOf(c, step);
  const [fee, setFee] = useFee(endpoint, c.id);
  const send: Send = async (suffix, body = {}) => {
    const cur = latest.current.case;
    let next: CaseResult;
    try {
      next = await api<CaseResult>(endpoint("/cases/" + cur.id + suffix), "POST", withRevision(body, cur.revision));
    } catch (e) {
      if ((e as { status?: number }).status === 409) {
        const fresh = await api<CaseResult>(endpoint("/cases/" + cur.id));
        if (fresh.case.revision > latest.current.case.revision) {
          latest.current = fresh;
          setResult(fresh);
          throw new Error(t("Der Fall wurde zwischenzeitlich bearbeitet. Bitte prüfen Sie den aktuellen Stand und wiederholen Sie Ihre Aktion.", "This case has changed. Review the latest version and try again."));
        }
      }
      throw e;
    }
    latest.current = next;
    setResult(next);
    return next;
  };
  const act: Act = async (work, done) => {
    lock(true);
    fail("");
    inform("");
    try {
      await work();
      if (done) inform(done);
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  };
  const ack = async () => {
    if (!latest.current.case.pilot_ack?.[result.viewer.id])
      await send("/pilot/ack");
  };
  // While the team works, the page refreshes itself. No reload button.
  useEffect(() => {
    if (!["waiting", "report", "stopped", "input"].includes(step)) return;
    let active = true;
    const id = setInterval(() => {
      api<CaseResult>(endpoint("/cases/" + c.id))
        .then((v) => {
          if (active && v.case.revision > latest.current.case.revision) {
            latest.current = v;
            setResult(v);
          }
        })
        .catch(() => {});
    }, 20000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [step, c.id]);

  if (step === "questions")
    return (
      <CustomerQuestionnaire
        key={c.id}
        result={result}
        startAtQuestion={acked && (startedCase === c.id || c.intake_input?.version === 4)}
        latest={() => latest.current}
        send={send}
        acked={acked}
        done={() => inform("Antworten eingereicht.")}
      />
    );
  const next = banner(step, c);
  const senior = personName(c.process?.team?.senior);
  const status = (
    <>
      {error && <p role="alert">{error}</p>}
      {notice && (
        <p role="status" className="saved">
          <Check size={16} /> {caseText(notice)}
        </p>
      )}
    </>
  );
  return (
    <>
      <div className="pagehead">
        <div>
          <span className="lbl">
            {t("Prüfauftrag ·", "Assessment ·")} <span className="mono">{c.id}</span>
          </span>
          <h1>{c.client || c.name || t("Ihr Prüfauftrag", "Your assessment")}</h1>
          <div className="pillrow">
            {c.product && <span className="chip mute">{c.product}</span>}
            {senior && <span className="chip mute">{t("Prüfer", "Assessor")} {senior}</span>}
          </div>
        </div>
        {step === "scope" && !asking && (
          <button className="btn" onClick={() => ask(true)}>
            <MessageSquare /> {t("Rückfrage zum Umfang", "Ask about the scope")}
          </button>
        )}
      </div>
      <ol className="phasebar" aria-label={t("Ablauf", "Progress")}>
        {PHASES.map((p, i) => (
          <li
            key={caseText(p)}
            className={i < phase ? "done" : i === phase ? "now" : ""}
            aria-current={i === phase ? "step" : undefined}
          >
            <i />
            <span>{caseText(p)}</span>
          </li>
        ))}
      </ol>
      <div className={"card nextstep" + (next.mine ? "" : " wait")}>
        <span className="dot">{next.mine ? <UserRound /> : <Clock />}</span>
        <div>
          <span className="lbl">{next.label}</span>
          <strong>{next.text}</strong>
        </div>
      </div>
      {step === "report" ? (
        <ReportStep
          c={c}
          busy={busy}
          act={act}
          send={send}
          status={status}
          endpoint={endpoint}
          fee={fee}
          setFee={setFee}
        />
      ) : (
        <div className="columns">
          {step === "participants" ? (
            <Participants c={c} busy={busy} act={act} send={send} />
          ) : step === "scope" ? (
            asking ? (
              <ScopeQuestion
                busy={busy}
                acked={acked}
                cancel={() => ask(false)}
                submit={(text) =>
                  act(async () => {
                    await ack();
                    await send("/scope/request-change", { message: text });
                    ask(false);
                  }, "Rückfrage gesendet.")
                }
              />
            ) : (
              <ScopeView c={c} />
            )
          ) : step === "work" ? (
            <WorkStep
              key={openWork(c)[0].id}
              items={openWork(c)}
              busy={busy}
              act={act}
              send={send}
            />
          ) : step === "facts" ? (
            <Facts c={c} />
          ) : step === "input" ? (
            <section className="card sheet stage"><h2>{t("Ihre Anfrage ist eingegangen", "We received your request")}</h2>
              <p>{t("Ihr Prüfer hat Ihre Angaben. Sobald der Fragebogen bereitsteht, können Sie hier beginnen.", "Your assessor has your details. You can start here once the questionnaire is ready.")}</p>
              <details><summary>{t("Angaben ansehen oder ergänzen", "View or add details")}</summary><Input
              c={c}
              acked={acked}
              busy={busy}
              act={act}
              send={send}
              ack={ack}
            /></details></section>
          ) : (
            <Waiting c={c} step={step} phase={phase} text={next.text} />
          )}
          <aside className="card sheet side">
            {step === "scope" ? (
              <ScopeConfirm
                c={c}
                acked={acked}
                busy={busy}
                senior={senior}
                fee={fee}
                confirm={(contact) =>
                  act(async () => {
                    await ack();
                    if (contact && latest.current.case.process?.step === "beteiligte") {
                      await send("/process/name-participants", { participants: [contact], contact_format: "split" });
                    }
                    if (c.questionnaire_prepared) startQuestions(c.id);
                    await send("/scope/confirm-customer");
                  }, c.questionnaire_prepared ? "Angaben bestätigt." : "Angebot angenommen.")
                }
              />
            ) : step === "facts" ? (
              <FactFeedback busy={busy} act={act} send={send} />
            ) : step === "work" ? (
              <WorkEvidence
                key={openWork(c)[0].id}
                w={openWork(c)[0]}
                files={(c.evidence ?? []).filter(e => openWork(c)[0].evidence_ids?.includes(e.id)).map(e => e.name)}
                busy={busy}
                act={act}
                send={send}
              />
            ) : (
              <Ahead phase={phase} senior={senior} direct={c.intake_input?.version === 4} />
            )}
            {status}
          </aside>
        </div>
      )}
    </>
  );
}

function Ahead({ phase, senior, direct }: { phase: number; senior: string; direct: boolean }) {
  const details = direct ? [
    t("Unternehmen und Leistung angeben", "Describe the company and service"),
    t("Angaben bestätigen und Fragebogen starten", "Confirm details and start the questionnaire"),
    caseText(AHEAD[2]), caseText(AHEAD[3]),
    t("Prüfbericht lesen und PDF herunterladen", "Read the report and download the PDF"),
  ] : AHEAD.map(text => caseText(text));
  return (
    <>
      <h2>{t("So geht es weiter", "What happens next")}</h2>
      <ol className="ahead">
        {PHASES.map((p, i) => (
          <li key={caseText(p)} className={i < phase ? "done" : i === phase ? "now" : ""}>
            <span className="n">{i < phase ? <Check /> : i + 1}</span>
            <span>
              <strong>{caseText(p)}</strong>
              <small>{details[i]}</small>
            </span>
          </li>
        ))}
      </ol>
      {senior && (
        <p className="lbl foot">
          <UserRound size={14} /> {t("Ihr Prüfer:", "Your assessor ·")} {senior}
        </p>
      )}
    </>
  );
}

function Consent({
  checked,
  set,
}: {
  checked: boolean;
  set: (v: boolean) => void;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => set(e.target.checked)}
      />
      <span>
        <strong>{t("Hinweise zur Pilotphase gelesen", "I have read the pilot information")}</strong>
        <small>{pilotNote()}</small>
      </span>
    </label>
  );
}

function ContactFields({ s }: { s: Participant }) {
  return (
        <div className="grid2">
          <label>
            Name
            <input name="name" required maxLength={120} defaultValue={s.name} />
          </label>
          <label>
            {t("Aufgabe im Unternehmen", "Role in the company")}
            <input name="role" required maxLength={120} defaultValue={s.role} />
          </label>
          <label>
            {t("E-Mail", "Email")}
            <input
              name="email"
              type="email"
              required
              maxLength={160}
              defaultValue={s.email}
            />
          </label>
          <label>
            {t("Telefonnummer", "Phone number")}
            <input
              name="phone"
              type="tel"
              required
              minLength={5}
              maxLength={40}
              defaultValue={s.phone}
            />
          </label>
        </div>
  );
}

function Participants({
  c,
  busy,
  act,
  send,
}: {
  c: CaseRecord;
  busy: boolean;
  act: Act;
  send: Send;
}) {
  const s: Participant = c.participant_suggestions?.[0] ?? {};
  return (
    <section className="card sheet stage">
      <h2>{t("Ansprechperson benennen", "Add a contact")}</h2>
      <p className="muted">
        {t("Wer beantwortet die Fragen und ist für Rückfragen erreichbar?", "Who will answer the questions and handle follow-ups?")}
      </p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const v = Object.fromEntries(new FormData(e.currentTarget));
          void act(
            () =>
              send("/process/name-participants", {
                contact_format: "split",
                participants: [v],
              }),
            "Ansprechperson gespeichert.",
          );
        }}
      >
        <ContactFields s={s} />
        <div className="actions">
          <button className="btn p" disabled={busy}>
            {t("Ansprechperson bestätigen", "Confirm contact")} <ArrowRight />
          </button>
        </div>
      </form>
    </section>
  );
}

function ScopeView({ c, confirmed }: { c: CaseRecord; confirmed?: boolean }) {
  return (
    <section className="card sheet stage">
      <div className="sech">
        <h2>{t("Ihr Prüfumfang", "Your assessment scope")}</h2>
        {confirmed ? (
          <span className="chip ok">{t("Bestätigt", "Confirmed")}</span>
        ) : (
          <span className="lbl">{t("Bitte vollständig lesen", "Please read in full")}</span>
        )}
      </div>
      {c.objective && (
        <div className="block">
          <span className="lbl">{t("Ziel der Prüfung", "Assessment objective")}</span>
          <p className="prose">{c.objective}</p>
        </div>
      )}
      <div className="block">
        <span className="lbl">{t("Umfang", "Scope")}</span>
        <p className="prose">{c.scope || t("Noch nicht beschrieben.", "No description yet.")}</p>
      </div>
      <div className="tiles">
        <div className="tile">
          <span className="ico">
            <CircleSlash />
          </span>
          <span>
            <span className="lbl">{t("Nicht im Umfang", "Out of scope")}</span>
            <span className="prose">
              {c.exclusions || t("Keine Ausschlüsse angegeben", "No exclusions specified")}
            </span>
          </span>
        </div>
        <div className="tile">
          <span className="ico">
            <FileText />
          </span>
          <span>
            <span className="lbl">{t("Ergebnis", "Deliverable")}</span>
            <span>{t("Prüfbericht, vom Senior freigegeben", "Assessment report approved by the Senior Assessor")}</span>
          </span>
        </div>
      </div>
    </section>
  );
}

function ScopeConfirm({
  c,
  acked,
  busy,
  senior,
  fee,
  confirm,
}: {
  c: CaseRecord;
  acked: boolean;
  busy: boolean;
  senior: string;
  fee: Fee | null;
  confirm: (contact?: Record<string, FormDataEntryValue>) => void;
}) {
  const [ok, setOk] = useState(false),
    [consent, setConsent] = useState(acked);
  const note = fee?.enabled ? withoutFeeLine(c.scope_sent_message ?? "", offerFee(fee.quote,fee.ada)) : c.scope_sent_message;
  return (
    <>
      <div className="sech">
        <h2>{c.questionnaire_prepared ? t("Ihre Angaben bestätigen", "Confirm your details") : t("Angebot", "Offer")}</h2>
        <span className="lbl">{t("von", "from")} {senior || t("Ihrem Prüfer", "your assessor")}</span>
      </div>
      {note && <p className="prose">{note}</p>}
      {fee?.enabled && (
        <>
          <div className="amount"><FeeLabel fee={fee} /></div>
          <p className="muted">
            {t("Zu überweisen beim Download des Prüfberichts. Bis dahin zahlen Sie nichts.", "Pay when you download the assessment report. No payment is due before then.")}
          </p>
        </>
      )}
      <form className="form" onSubmit={event => {
        event.preventDefault();
        confirm(c.process?.step === "beteiligte" ? Object.fromEntries(new FormData(event.currentTarget)) : undefined);
      }}>
      {c.process?.step === "beteiligte" && <fieldset><legend>{t("Ansprechperson", "Contact")}</legend>
        <ContactFields s={c.participant_suggestions?.[0] ?? {}} /></fieldset>}
      <div className="checks">
        {!acked && <Consent checked={consent} set={setConsent} />}
        <label className="check">
          <input
            type="checkbox"
            checked={ok}
            onChange={(e) => setOk(e.target.checked)}
          />
          <span>
            <strong>{c.questionnaire_prepared ? t("Meine Angaben und die beschriebenen Grenzen stimmen", "My details and the stated scope are correct") : t("Umfang und Ausschlüsse gelesen", "I have read the scope and exclusions")}</strong>
            <small>
              {c.scope_version
                ? t("Fassung ", "Version ") + c.scope_version
                : t("Aktuelle Fassung", "Current version")}
            </small>
          </span>
        </label>
      </div>
      <button
        className="btn p big"
        disabled={busy || !ok || !consent || (c.questionnaire_prepared && !fee)}
        type="submit"
      >
        {c.questionnaire_prepared ? t("Angaben bestätigen und starten", "Confirm details and start") : t("Angebot annehmen", "Accept offer")} <ArrowRight />
      </button></form>
      <p className="lbl note">{c.questionnaire_prepared && !fee ? t("Honorar wird geladen …", "Loading fee …") : t("Danach beantworten Sie die Fragen.", "You can then answer the questions.")}</p>
    </>
  );
}

export function useFee(endpoint: (path: string) => string, id: string) {
  const [fee, setFee] = useState<Fee | null>(null);
  useEffect(() => {
    let active = true;
    const read = () =>
      api<Fee>(endpoint("/fee/" + id))
        .then((v) => active && setFee(v))
        .catch(() => {});
    void read();
    // Cardano confirmations and manual receipts can arrive in another session.
    const timer = setInterval(() => {
      if (!document.hidden && (!fee || fee.state === "pending" || fee.state === "invoice")) void read();
    }, 7000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id, fee?.state]);
  return [fee, setFee] as const;
}

function ScopeQuestion({
  busy,
  acked,
  cancel,
  submit,
}: {
  busy: boolean;
  acked: boolean;
  cancel: () => void;
  submit: (text: string) => void;
}) {
  const [text, set] = useState(""),
    [consent, setConsent] = useState(acked);
  return (
    <section className="card sheet stage">
      <h2>{t("Rückfrage zum Umfang", "Ask about the scope")}</h2>
      <p className="muted">
        {t("Was soll Ihr Prüfer am Umfang ändern oder erklären?", "What would you like your assessor to change or clarify about the scope?")}
      </p>
      <textarea
        rows={8}
        value={text}
        minLength={10}
        maxLength={2000}
        onChange={(e) => set(e.target.value)}
        aria-label={t("Rückfrage zum Umfang", "Ask about the scope")}
      />
      {!acked && <Consent checked={consent} set={setConsent} />}
      <div className="actions split">
        <button className="btn" disabled={busy} onClick={cancel}>
          {t("Abbrechen", "Cancel")}
        </button>
        <button
          className="btn p"
          disabled={busy || !consent || text.trim().length < 10}
          onClick={() => submit(text.trim())}
        >
          {t("Rückfrage senden", "Send question")} <ArrowRight />
        </button>
      </div>
    </section>
  );
}

function Input({
  c,
  acked,
  busy,
  act,
  send,
  ack,
}: {
  c: CaseRecord;
  acked: boolean;
  busy: boolean;
  act: Act;
  send: Send;
  ack: () => Promise<void>;
}) {
  const f = c.customer_scope_input?.fields ?? {};
  const [consent, setConsent] = useState(acked);
  return (
    <section className="card sheet stage">
      <h2>{t("Angaben zum Auftrag", "Assessment details")}</h2>
      <p className="muted">
        {t("Freiwillig. Damit kann Ihr Prüfer den Umfang genauer entwerfen.", "Optional. These details help your assessor define the scope.")}
      </p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const fields = Object.fromEntries(new FormData(e.currentTarget));
          void act(async () => {
            await ack();
            await send("/scope/customer-input", { fields });
          }, "Angaben gespeichert.");
        }}
      >
        <label>
          {t("Unternehmen", "Company")}
          <input name="client" defaultValue={f.client ?? c.client} maxLength={160} />
        </label>
        <label>
          {t("Was soll die Prüfung klären?", "What should the assessment clarify?")}
          <textarea
            name="objective"
            rows={4}
            defaultValue={f.objective ?? c.objective}
            maxLength={4000}
          />
        </label>
        <label>
          {t("Beschreibung des Unternehmens", "Company description")}
          <textarea
            name="company_description"
            rows={4}
            defaultValue={f.company_description}
            maxLength={4000}
          />
        </label>
        {!acked && <Consent checked={consent} set={setConsent} />}
        <div className="actions">
          <button className="btn p" disabled={busy || !consent}>
            {t("Angaben speichern", "Save details")}
          </button>
        </div>
      </form>
    </section>
  );
}

function WorkStep({
  items,
  busy,
  act,
  send,
}: {
  items: WorkItem[];
  busy: boolean;
  act: Act;
  send: Send;
}) {
  const w = items[0];
  const [note, setNote] = useState("");
  return (
    <section className="card sheet stage">
      <div className="pillrow">
        <span className="chip mute">{t("Anfrage 1 von", "Request 1 of")} {items.length}</span>
        <span className="chip mute mono">
          {w.question_id || w.criterion_id}
        </span>
      </div>
      <h1 className="question">{caseText(w.title)}</h1>
      {w.question_text && <p><strong>{t("Zur Frage", "Go to question")}</strong><br />{catalog(w.question_text)}</p>}
      {w.description && <p className="prose">{w.description}</p>}
      {w.assessor_reply && w.assessor_reply !== "Zur Bearbeitung veröffentlicht" && (
        <div className="quote">
          <span className="lbl">{t("Prüfteam", "Assessment team")}</span>
          <p className="prose">{w.assessor_reply}</p>
        </div>
      )}
      <label className="field">
        {t("Ihre Antwort", "Your answer")}
        <textarea
          rows={6}
          minLength={2}
          maxLength={2500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="actions">
        <button
          className="btn p"
          disabled={busy || note.trim().length < 2 || (w.requires_attachment && !w.evidence_ids?.length)}
          onClick={() =>
            void act(
              () =>
                send("/work-items/" + w.id + "/submit", {
                  data: { note: note.trim() },
                }),
              "Antwort eingereicht.",
            )
          }
        >
          {t("Antwort einreichen", "Submit answer")} <ArrowRight />
        </button>
      </div>
    </section>
  );
}

function WorkEvidence({
  w,
  files,
  busy,
  act,
  send,
}: {
  w: WorkItem;
  files: string[];
  busy: boolean;
  act: Act;
  send: Send;
}) {
  const [file, setFile] = useState("");
  return (
    <>
      <div className="split">
        <h2>{t("Nachweis", "Evidence")}</h2>
        <span className="chip mute">{files.length || file ? t("Angefügt", "Attached") : w.requires_attachment ? t("Erforderlich", "Required") : "Optional"}</span>
      </div>
      {w.expected_evidence && (
        <div className="example">
          <span className="lbl">{t("Benötigt", "Required")}</span>
          <FileText size={32} />
          <strong>{w.expected_evidence}</strong>
        </div>
      )}
      {w.due_date && (
        <p className="lbl">
          {t("Frist", "Due")} {new Date(w.due_date).toLocaleDateString(t("de-DE", "en-GB"))}
        </p>
      )}
      <label className={"drop " + (file ? "on" : "")}>
        <Paperclip />
        <span>
          {file || t("Datei hierher ziehen oder auswählen", "Drop or select a file")}
          <small>{t("PDF, DOCX oder TXT · bis 10 MB", "PDF, DOCX or TXT · up to 10 MB")}</small>
        </span>
        <input
          aria-label={t("Nachweis anfügen", "Attach evidence")}
          type="file"
          accept=".pdf,.docx,.txt"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const body = new FormData();
            body.set("work_item_id", w.id);
            body.set("criterion_ids", w.criterion_id);
            if (w.question_id) body.set("question_id", w.question_id);
            body.set("file", f);
            void act(async () => {
              await send("/evidence", body);
              setFile(f.name);
            }, "Nachweis gespeichert.");
          }}
        />
      </label>
      {files.map((name, i) => <p key={i}>{name}</p>)}
    </>
  );
}

function Facts({ c }: { c: CaseRecord }) {
  return (
    <section className="card sheet stage">
      <h2>{t("Feststellungen prüfen", "Check findings")}</h2>
      <p className="muted">
        {t("Stimmen die Sachverhalte? Sie geben damit keine fachliche Bewertung frei.", "Are the facts correct? You are only confirming the facts, not approving the assessment.")}
      </p>
      {c.third_party && c.draft?.findings && <ReportSummary criteria={c.criteria??[]} findings={c.draft.findings}/>}
      <div className="findings">
        {(c.draft?.findings ?? []).map((f) => (
          <div className="finding" key={f.criterion_id}>
            <span className="lbl mono">{f.criterion_id}</span>
            <h3>{catalog(f.title)}</h3>
              {c.third_party&&f.question_results?.length?<ReportFinding review={f}/>:<>
                {f.finding && <p className="prose">{f.finding}</p>}
                {f.rationale && <p className="prose">{f.rationale}</p>}
              </>}
          </div>
        ))}
      </div>
    </section>
  );
}

function FactFeedback({
  busy,
  act,
  send,
}: {
  busy: boolean;
  act: Act;
  send: Send;
}) {
  const [text, set] = useState("");
  return (
    <>
      <h2>{t("Ihre Rückmeldung", "Your feedback")}</h2>
      <label>
        {t("Sachliche Korrekturen", "Factual corrections")}
        <textarea
          rows={8}
          maxLength={4000}
          value={text}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <p className="lbl">{t("Leer lassen, wenn alles stimmt.", "Leave blank if the facts are correct.")}</p>
      <button
        className="btn p big"
        disabled={busy}
        onClick={() =>
          void act(
            () =>
              send("/process/fact-feedback", {
                message: text,
                confirmed: !text.trim(),
              }),
            "Faktenprüfung abgeschlossen.",
          )
        }
      >
        {text.trim() ? t("Korrekturen senden", "Send corrections") : t("Alles korrekt", "All correct")} <ArrowRight />
      </button>
    </>
  );
}

function Waiting({
  c,
  step,
  phase,
  text,
}: {
  c: CaseRecord;
  step: Step;
  phase: number;
  text: string;
}) {
  const submitted = (c.tasks ?? []).filter(
    (t) => t.status === "eingereicht" || t.status === "abgeschlossen",
  ).length;
  return (
    <section className="card sheet stage waitstate">
      <span className="lbl">{caseText(PHASES[Math.min(phase, 4)])}</span>
      <h2 className="big">{step === "stopped" ? t("Auftrag gestoppt", "Assessment stopped") : text}</h2>
      <p className="muted">
        {step === "stopped"
          ? c.stopped?.reason || t("Bitte wenden Sie sich an Ihren Prüfer.", "Please contact your assessor.")
          : t("Sie müssen gerade nichts tun. Diese Seite aktualisiert sich selbst.", "No action needed. This page refreshes automatically.")}
      </p>
      {submitted > 0 && step !== "stopped" && (
        <p className="saved">
          <Check size={16} /> {submitted}{" "}
          {submitted === 1 ? t("Thema eingereicht", "topic submitted") : t("Themen eingereicht", "topics submitted")}
        </p>
      )}
    </section>
  );
}

function ReportStep({
  c,
  busy,
  act,
  send,
  status,
  endpoint,
  fee,
  setFee,
}: {
  c: CaseRecord;
  busy: boolean;
  act: Act;
  send: Send;
  status: React.ReactNode;
  endpoint: (path: string) => string;
  fee: Fee | null;
  setFee: (v: Fee) => void;
}) {
  const report = c.reports!.at(-1)!;
  const [read, setRead] = useState(false);
  const open =
    c.process?.step === "bericht_uebermittelt" && Boolean(c.assessment_profile);
  const reviews = Object.entries(report.reviews ?? {});
  const title = (id: string) =>
    report.criteria_snapshot?.find((q) => q.id === id)?.title || id;
  return (
    <div className="columns">
      <section className="card sheet customer-report">
        <div className="reporthero">
          <span className="pdficon">
            <i />
            <small>PDF</small>
          </span>
          <div>
            <span className="lbl mono">{report.id}</span>
            <h2 className="big">{t("Ihr Prüfbericht", "Your assessment report")}</h2>
            <p className="muted">
              {t("Freigegeben von", "Released by")} {report.assessor} {t("am", "on")}{" "}
              {new Date(report.senior_approved_at).toLocaleDateString(t("de-DE", "en-GB"))}
            </p>
          </div>
        </div>
        <div className="block">
          <span className="lbl">{t("Prüfumfang", "Scope")}</span>
          <p className="prose">{report.scope}</p>
        </div>
        {c.third_party && <ReportSummary criteria={report.criteria_snapshot ?? c.criteria ?? []} reviews={report.reviews??{}} openCriteria={report.open_criteria}/>}
        <div className="findings">
          {reviews.map(([id, f]) => (
            <div className="finding" key={id}>
              <div className="split">
                <span className="lbl mono">{id}</span>
                {!c.third_party&&<span className={"chip " + rating(f.fulfillment)}>
                  {caseText(f.fulfillment)}
                </span>}
              </div>
              <h3>{catalog(title(id))}</h3>
              <ReportFinding review={f} />
            </div>
          ))}
        </div>
        {report.open_criteria?.length ? (
          <p className="lbl">
            {t("Offene Kriterien:", "Open criteria ·")} {report.open_criteria.join(", ")}
          </p>
        ) : null}
        {report.warning && <p className="lbl">{catalog(report.warning)}</p>}
      </section>
      <aside className="card sheet side">
        {c.third_party?<h2>{t("Prüfbericht als PDF","Report PDF")}</h2>:<>
        <h2>{t("Kurz zusammengefasst", "Summary")}</h2>
        <div className="counts">
          {(["erfüllt", "teilweise erfüllt", "nicht erfüllt"] as const).map(
            (r) => (
              <div key={r}>
                <span className="num">
                  {
                    reviews.filter(([, f]) => f.fulfillment.toLowerCase() === r)
                      .length
                  }
                </span>
                <small>{caseText(r[0].toUpperCase() + r.slice(1))}</small>
              </div>
            ),
          )}
        </div></>}
        <PdfDownload
          id={c.id}
          company={c.client || ""}
          busy={busy}
          act={act}
          endpoint={endpoint}
          fee={fee}
          setFee={setFee}
        />
        <div className="foot">
          {open ? (
            <div className="checks">
              <label className="check">
                <input
                  type="checkbox"
                  checked={read}
                  onChange={(e) => setRead(e.target.checked)}
                />
                <span>
                  <strong>{t("Ich habe den Bericht gelesen", "I have read the report")}</strong>
                  <small>{t("Die Kenntnisnahme wird protokolliert.", "Your acknowledgement will be recorded.")}</small>
                </span>
              </label>
              <button
                className="btn p big"
                disabled={busy || !read}
                onClick={() =>
                  void act(
                    () => send("/process/customer-decision", {}),
                    "Kenntnisnahme gespeichert.",
                  )
                }
              >
                {t("Bericht zur Kenntnis nehmen", "Acknowledge report")} <ArrowRight />
              </button>
            </div>
          ) : c.customer_decision?.at ? (
            <p className="saved">
              <Check size={16} /> {t("Zur Kenntnis genommen am", "Acknowledged on")}{" "}
              {new Date(c.customer_decision.at).toLocaleDateString(t("de-DE", "en-GB"))}
            </p>
          ) : null}
          {status}
        </div>
      </aside>
    </div>
  );
}
// The PDF: the customer pays the fee with a plain transfer, then downloads it.
function PdfDownload({
  company,
  id,
  busy,
  act,
  endpoint,
  fee,
  setFee,
}: {
  id: string;
  company: string;
  busy: boolean;
  act: Act;
  endpoint: (path: string) => string;
  fee: Fee | null;
  setFee: (v: Fee) => void;
}) {
  const [anchor, setAnchor] = useState<Anchor["report"] | undefined>();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setSlow(true), 12000);
    return () => window.clearTimeout(timeout);
  }, [id]);
  const [wallet, pick] = useState("");
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    const read = () => api<Anchor>(endpoint("/release/" + id))
      .then((v) => {
        if (!active) return;
        setAnchor(v.report);
        if (v.report?.state === "pending") timer = window.setTimeout(read, 7000);
      })
      .catch(() => {
        if (active) timer = window.setTimeout(read, 10000);
      });
    void read();
    return () => {
      window.clearTimeout(timer);
      active = false;
    };
  }, [id]);
  if (anchor === undefined || !fee) return <p className="lbl" role="status">{slow
    ? t("Der Zahlungs- und PDF-Status ist derzeit nicht abrufbar. Wir versuchen es erneut.", "Payment and PDF status are currently unavailable. Retrying …")
    : t("Zahlungs- und PDF-Status wird geladen …", "Loading payment and PDF status …")}</p>;
  if (!anchor)
    return (
      <p className="lbl note">
        {t("Die PDF-Fassung stellt Ihr Prüfer mit der Freigabe bereit.", "Your assessor will make the PDF available when they release the report.")}
      </p>
    );
  const due = fee.enabled && fee.state !== "paid";
  return (
    <div className="block">
      <PdfProof key={anchor.fingerprint} report={anchor} />
      {anchor.hash && (
        <a
          className="lbl mono"
          href={explorer(anchor.hash)}
          target="_blank"
          rel="noreferrer"
        >
          {anchor.state === "anchored"
            ? t("Auf Cardano verankert", "Recorded on Cardano")
            : t("Verankerung läuft", "Recording on Cardano")}{" "}
          · {short(anchor.hash)}
        </a>
      )}
      {anchor.state !== "anchored" ? (
        <p role="status">{t("Die Bestätigung des PDF-Fingerprints auf Cardano Preprod steht aus.", "The PDF fingerprint is awaiting confirmation on Cardano Preprod.")}</p>
      ) : <InvoicePayment fee={fee} endpoint={endpoint} id={id} company={company} busy={busy} act={act} setFee={setFee}>
        {due && fee.state === "pending" ? (
        <div className="check static">
          <span className="spin" aria-hidden="true" />
          <span>
            <strong>{t("Überweisung wird bestätigt", "Awaiting transfer confirmation")}</strong>
            <small>{t("Auf Preprod meist unter einer Minute.", "Usually less than a minute on Preprod.")}</small>
          </span>
        </div>
      ) : due ? (
        <>
          <div className="amount">
            <span className="num">{fee.ada.toLocaleString(t("de-DE", "en-GB"))}</span>
            <span className="muted">{t("tADA Honorar", "tADA fee")}</span>
          </div>
          <p className="lbl note">{t("Cardano Preprod · Testzahlung zuzüglich Netzwerkgebühr", "Cardano Preprod · Test payment plus network fee")}</p>
          <details className="proof-details"><summary>{t("Empfänger prüfen", "Check recipient")}</summary>
            <code>{fee.address}</code>
          </details>
          <WalletPick value={wallet} pick={pick} />
          <button
            className="btn p big"
            disabled={busy || !wallets().length}
            onClick={() =>
              void act(async () => {
                await signAndSend(
                  wallet,
                  (address) =>
                    api(endpoint("/fee/" + id + "/plan"), "POST", { address }),
                  (hash, witness) =>
                    api(endpoint("/fee/" + id + "/witness"), "POST", {
                      hash,
                      witness,
                    }),
                );
                setFee(await api<Fee>(endpoint("/fee/" + id)));
              }, "Überweisung gesendet.")
            }
          >
            <Wallet /> {t("Überweisen", "Transfer")}
          </button>
          <p className="lbl note">
            {t("An", "To")} {short(fee.address)}{t(". Danach können Sie die PDF herunterladen.", ". You can then download the PDF.")}
          </p>
        </>
      ) : (
        <button
          className="btn p big"
          disabled={busy}
          onClick={() =>
            void act(() => download(endpoint("/report/" + id), portalHeaders()))
          }
        >
          <Download /> {t("PDF herunterladen", "Download PDF")}
        </button>
      )}</InvoicePayment>}
      {fee.hash && (
        <a
          className="lbl mono"
          href={explorer(fee.hash)}
          target="_blank"
          rel="noreferrer"
        >
          {t("Überweisung ·", "Transfer ·")} {short(fee.hash)}
        </a>
      )}
    </div>
  );
}

function rating(v: string) {
  const s = v.toLowerCase();
  return s === "erfüllt"
    ? "ok"
    : s === "nicht erfüllt"
      ? "bad"
      : s === "teilweise erfüllt"
        ? "attn"
        : "mute";
}

function CustomerQuestionnaire({
  startAtQuestion, result,
  latest,
  send,
  acked,
  done,
}: {
  result: CaseResult;
  startAtQuestion: boolean;
  latest: () => CaseResult;
  send: Send;
  acked: boolean;
  done: () => void;
}) {
  // Keep the question order for this visit. A submission can close one task at a time.
  const [tasks] = useState(
    () =>
      new Set(
        (result.case.tasks ?? []).filter(editableTask).map((task) => task.id),
      ),
  );
  const questionInfo = (record: CaseResult) =>
    (record.case.criteria ?? []).flatMap((criterion) => {
      const task = record.case.tasks?.find(
        (task) => task.criterion_id === criterion.id && tasks.has(task.id),
      );
      return task
        ? (criterion.subquestions ?? []).map((question) => ({
            question,
            criterion,
            task,
          }))
        : [];
    });
  function form(record: CaseResult): CaseView {
    const c = record.case;
    const items = questionInfo(record);
    return {
      id: c.id,
      name: c.client || c.name || t("Ihr Prüfauftrag", "Your assessment"),
      status: "draft",
      revision: c.revision,
      reference: c.id,
      chain: {},
      digest: null,
      released: null,
      reviews: {},
      senior: personName(c.process?.team?.senior) || t("Ihr Prüfteam", "Your assessment team"),
      profile: {
        version: c.client || c.name || t("Ihr Prüfauftrag", "Your assessment"),
        scope: c.scope || t("Freigegebener Prüfumfang", "Approved scope"),
        questions: items.map(({ question, criterion }) => ({
          id: question.id,
          title: question.question,
          options: question.options,
          type: question.type,
          code: question.code,
          condition: question.condition,
          topic: criterion.title,
          source: question.norm_element || "",
          example: question.proof || "",
          points: [],
          guidance: question.why || "",
        })),
      },
      answers: Object.fromEntries(
        items.flatMap(({ question, task }) => {
          const answer = task.sub_answers?.[question.id];
          const attachment = [...(c.evidence ?? [])]
            .reverse()
            .find((item) => item.question_ids?.includes(question.id));
          return answer || attachment
            ? [
                [
                  question.id,
                  {
                    choice: answer?.answer || "",
                    note: answer?.note || "",
                    marked: false,
                    evidence: attachment
                      ? { name: attachment.name, text: "" }
                      : null,
                  },
                ],
              ]
            : [];
        }),
      ),
    };
  }
  function item(id: string) {
    const entry = questionInfo(latest()).find(
      ({ question }) => question.id === id,
    );
    if (!entry)
      throw new Error(
        t("Die Frage ist in dieser Veröffentlichung nicht mehr enthalten. Bitte laden Sie den Auftrag neu.", "This question is no longer part of the questionnaire. Please reload your assessment."),
      );
    if (!editableTask(entry.task))
      throw new Error(t("Diese Antwort wurde bereits eingereicht.", "This answer has already been submitted."));
    return entry;
  }
  const c = form(result);
  if (!c.profile.questions.length)
    return (
      <section className="card sheet">
        <p>{t("Derzeit sind keine Fragen zur Bearbeitung veröffentlicht.", "No questions are currently available.")}</p>
      </section>
    );
  return (
    <Questionnaire
      startAtQuestion={startAtQuestion}
      c={c}
      update={() => {}}
      consent={
        acked
          ? undefined
          : {
              title: t("Hinweise zur Pilotphase gelesen", "I have read the pilot information"),
              text: pilotNote(),
              accept: async () => {
                if (!latest().case.pilot_ack?.[latest().viewer.id])
                  await send("/pilot/ack");
              },
            }
      }
      persistence={{
        choices: CHOICES,
        save: async (_current, id, value) => {
          const { task } = item(id);
          return form(
            await send("/tasks/" + task.id + "/draft", {
              answers: { [id]: { answer: value.choice, note: value.note } },
            }),
          );
        },
        submit: async () => {
          for (const task of latest().case.tasks ?? []) {
            if (tasks.has(task.id) && editableTask(task))
              await send("/tasks/" + task.id + "/submit", {});
          }
          done();
          return form(latest());
        },
        attach: async (_current, id, file) => {
          const { criterion } = item(id);
          if (
            !/\.(pdf|docx|txt)$/i.test(file.name) ||
            file.size > 10 * 1024 * 1024
          )
            throw new Error(t("Bitte PDF, DOCX oder TXT bis 10 MB auswählen.", "Select a PDF, DOCX or TXT file up to 10 MB."));
          const body = new FormData();
          body.set("criterion_ids", criterion.id);
          body.set("question_id", id);
          body.set("file", file);
          return form(await send("/evidence", body));
        },
      }}
    />
  );
}

export function CustomerCases({
  rows,
  busy,
  open,
  request,
  terms,
  error,
}: {
  rows: Summary[];
  busy: boolean;
  open: (id: string) => void;
  request: (data: ThirdPartyRequest) => void;
  terms: ThirdPartyTerms | null;
  error?: string;
}) {
  const [expanded, setExpanded] = useState(!rows.length);
  return (
    <>
      <AssessmentHeading company>
        {!!rows.length && <button type="button" className={expanded ? "btn" : "xp-primary"} aria-expanded={expanded}
          aria-controls="assessment-request" disabled={busy} onClick={() => setExpanded(!expanded)}>
          {expanded ? <><X size={17} />{t("Zurück zur Liste", "Back to list")}</>
            : <><Plus size={17} />{t("Assessment starten", "Start assessment")}</>}
        </button>}
      </AssessmentHeading>
      <div id="assessment-request" hidden={!expanded}>
        <ThirdPartyIntake request={request} terms={terms} busy={busy} error={error} pilotNote={pilotNote()} />
      </div>
      {!expanded && <AssessmentList company rows={rows} open={open} />}
    </>
  );
}
