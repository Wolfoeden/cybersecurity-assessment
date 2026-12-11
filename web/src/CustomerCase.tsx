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
  UserRound,
  Wallet,
} from "lucide-react";
import { PdfProof } from "./PdfProof";
import { Questionnaire } from "./Questionnaire";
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
const PILOT_NOTE =
  "Ihre Angaben und Nachweise werden verschlüsselt gespeichert. Die fachliche Freigabe erteilt der zuständige Senior. Die Kenntnisnahme wird in der Prüfspur protokolliert.";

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
    label: "Nächster Schritt · Sie sind dran",
    text,
  });
  if (step === "participants")
    return yours("Ansprechperson für die Prüfung benennen");
  if (step === "input") return { mine: false, label: "Beim Prüfteam", text: "Ihr Prüfer bereitet den Fragebogen vor" };
  if (step === "scope") return yours(c.questionnaire_prepared ? "Angaben bestätigen und Fragebogen starten" : "Angebot mit Prüfumfang annehmen");
  if (step === "work") {
    const items = openWork(c);
    if (items.length > 1) return yours(items.length + " Anfragen des Prüfteams bearbeiten");
    return yours(items[0].type === "evidence_request" ? "Angeforderten Nachweis einreichen" : "Rückfrage des Prüfteams beantworten");
  }
  if (step === "facts")
    return yours("Feststellungen auf sachliche Richtigkeit prüfen");
  if (step === "report" && c.process?.step === "bericht_uebermittelt")
    return yours("Bericht lesen und als PDF herunterladen");
  if (step === "report")
    return {
      mine: false,
      label: "Abgeschlossen",
      text: "Ihr Bericht liegt vor",
    };
  if (step === "stopped")
    return { mine: false, label: "Gestoppt", text: "Der Auftrag ruht" };
  if (who === "Wartet auf Kunde") return yours(what);
  return {
    mine: false,
    label:
      who === "Wartet auf Administration"
        ? "Im Moment bei XPORTAL"
        : "Im Moment beim Prüfteam",
    text: what || c.process?.label || "Ihr Auftrag wird bearbeitet",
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
          throw new Error("Der Fall wurde zwischenzeitlich bearbeitet. Bitte prüfen Sie den aktuellen Stand und wiederholen Sie Ihre Aktion.");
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
        startAtQuestion={startedCase === c.id && acked}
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
          <Check size={16} /> {notice}
        </p>
      )}
    </>
  );
  return (
    <>
      <div className="pagehead">
        <div>
          <span className="lbl">
            Prüfauftrag · <span className="mono">{c.id}</span>
          </span>
          <h1>{c.client || c.name || "Ihr Prüfauftrag"}</h1>
          <div className="pillrow">
            {c.product && <span className="chip mute">{c.product}</span>}
            {senior && <span className="chip mute">Prüfer {senior}</span>}
          </div>
        </div>
        {step === "scope" && !asking && (
          <button className="btn" onClick={() => ask(true)}>
            <MessageSquare /> Rückfrage zum Umfang
          </button>
        )}
      </div>
      <ol className="phasebar" aria-label="Ablauf">
        {PHASES.map((p, i) => (
          <li
            key={p}
            className={i < phase ? "done" : i === phase ? "now" : ""}
            aria-current={i === phase ? "step" : undefined}
          >
            <i />
            <span>{p}</span>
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
            <section className="card sheet stage"><h2>Ihre Anfrage ist eingegangen</h2>
              <p>Ihr Prüfer hat Ihre Angaben. Sobald der Fragebogen bereitsteht, können Sie hier beginnen.</p>
              <details><summary>Angaben ansehen oder ergänzen</summary><Input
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
              <Ahead phase={phase} senior={senior} />
            )}
            {status}
          </aside>
        </div>
      )}
    </>
  );
}

function Ahead({ phase, senior }: { phase: number; senior: string }) {
  return (
    <>
      <h2>So geht es weiter</h2>
      <ol className="ahead">
        {PHASES.map((p, i) => (
          <li key={p} className={i < phase ? "done" : i === phase ? "now" : ""}>
            <span className="n">{i < phase ? <Check /> : i + 1}</span>
            <span>
              <strong>{p}</strong>
              <small>{AHEAD[i]}</small>
            </span>
          </li>
        ))}
      </ol>
      {senior && (
        <p className="lbl foot">
          <UserRound size={14} /> Ihr Prüfer: {senior}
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
        <strong>Hinweise zur Pilotphase gelesen</strong>
        <small>{PILOT_NOTE}</small>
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
            Aufgabe im Unternehmen
            <input name="role" required maxLength={120} defaultValue={s.role} />
          </label>
          <label>
            E-Mail
            <input
              name="email"
              type="email"
              required
              maxLength={160}
              defaultValue={s.email}
            />
          </label>
          <label>
            Telefonnummer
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
      <h2>Ansprechperson benennen</h2>
      <p className="muted">
        Wer beantwortet die Fragen und ist für Rückfragen erreichbar?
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
            Ansprechperson bestätigen <ArrowRight />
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
        <h2>Ihr Prüfumfang</h2>
        {confirmed ? (
          <span className="chip ok">Bestätigt</span>
        ) : (
          <span className="lbl">Bitte vollständig lesen</span>
        )}
      </div>
      {c.objective && (
        <div className="block">
          <span className="lbl">Ziel der Prüfung</span>
          <p className="prose">{c.objective}</p>
        </div>
      )}
      <div className="block">
        <span className="lbl">Umfang</span>
        <p className="prose">{c.scope || "Noch nicht beschrieben."}</p>
      </div>
      <div className="tiles">
        <div className="tile">
          <span className="ico">
            <CircleSlash />
          </span>
          <span>
            <span className="lbl">Nicht im Umfang</span>
            <span className="prose">
              {c.exclusions || "Keine Ausschlüsse angegeben"}
            </span>
          </span>
        </div>
        <div className="tile">
          <span className="ico">
            <FileText />
          </span>
          <span>
            <span className="lbl">Ergebnis</span>
            <span>Prüfbericht, vom Senior freigegeben</span>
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
  return (
    <>
      <div className="sech">
        <h2>{c.questionnaire_prepared ? "Ihre Angaben bestätigen" : "Angebot"}</h2>
        <span className="lbl">von {senior || "Ihrem Prüfer"}</span>
      </div>
      {c.scope_sent_message && <p className="prose">{c.scope_sent_message}</p>}
      {fee?.enabled && (
        <>
          <div className="amount">
            <span className="num">{fee.ada.toLocaleString("de-DE")}</span>
            <span className="muted">tADA</span>
          </div>
          <p className="muted">
            Zu überweisen beim Download des Prüfberichts. Bis dahin zahlen Sie
            nichts.
          </p>
        </>
      )}
      <form className="form" onSubmit={event => {
        event.preventDefault();
        confirm(c.process?.step === "beteiligte" ? Object.fromEntries(new FormData(event.currentTarget)) : undefined);
      }}>
      {c.process?.step === "beteiligte" && <fieldset><legend>Ansprechperson</legend>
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
            <strong>{c.questionnaire_prepared ? "Meine Angaben und die beschriebenen Grenzen stimmen" : "Umfang und Ausschlüsse gelesen"}</strong>
            <small>
              {c.scope_version
                ? "Fassung " + c.scope_version
                : "Aktuelle Fassung"}
            </small>
          </span>
        </label>
      </div>
      <button
        className="btn p big"
        disabled={busy || !ok || !consent || (c.questionnaire_prepared && !fee)}
        type="submit"
      >
        {c.questionnaire_prepared ? "Angaben bestätigen und starten" : "Angebot annehmen"} <ArrowRight />
      </button></form>
      <p className="lbl note">{c.questionnaire_prepared && !fee ? "Honorar wird geladen …" : "Danach beantworten Sie die Fragen."}</p>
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
    // A sent transfer is checked on Preprod until it is in a block.
    const timer = setInterval(() => {
      if (!fee || fee.state === "pending") void read();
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
      <h2>Rückfrage zum Umfang</h2>
      <p className="muted">
        Was soll Ihr Prüfer am Umfang ändern oder erklären?
      </p>
      <textarea
        rows={8}
        value={text}
        minLength={10}
        maxLength={2000}
        onChange={(e) => set(e.target.value)}
        aria-label="Rückfrage zum Umfang"
      />
      {!acked && <Consent checked={consent} set={setConsent} />}
      <div className="actions split">
        <button className="btn" disabled={busy} onClick={cancel}>
          Abbrechen
        </button>
        <button
          className="btn p"
          disabled={busy || !consent || text.trim().length < 10}
          onClick={() => submit(text.trim())}
        >
          Rückfrage senden <ArrowRight />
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
      <h2>Angaben zum Auftrag</h2>
      <p className="muted">
        Freiwillig. Damit kann Ihr Prüfer den Umfang genauer entwerfen.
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
          Unternehmen
          <input name="client" defaultValue={f.client ?? c.client} maxLength={160} />
        </label>
        <label>
          Was soll die Prüfung klären?
          <textarea
            name="objective"
            rows={4}
            defaultValue={f.objective ?? c.objective}
            maxLength={4000}
          />
        </label>
        <label>
          Beschreibung des Unternehmens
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
            Angaben speichern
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
        <span className="chip mute">Anfrage 1 von {items.length}</span>
        <span className="chip mute mono">
          {w.question_id || w.criterion_id}
        </span>
      </div>
      <h1 className="question">{w.title}</h1>
      {w.question_text && <p><strong>Zur Frage</strong><br />{w.question_text}</p>}
      {w.description && <p className="prose">{w.description}</p>}
      {w.assessor_reply && w.assessor_reply !== "Zur Bearbeitung veröffentlicht" && (
        <div className="quote">
          <span className="lbl">Prüfteam</span>
          <p className="prose">{w.assessor_reply}</p>
        </div>
      )}
      <label className="field">
        Ihre Antwort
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
          Antwort einreichen <ArrowRight />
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
        <h2>Nachweis</h2>
        <span className="chip mute">{files.length || file ? "Angefügt" : w.requires_attachment ? "Erforderlich" : "Optional"}</span>
      </div>
      {w.expected_evidence && (
        <div className="example">
          <span className="lbl">Benötigt</span>
          <FileText size={32} />
          <strong>{w.expected_evidence}</strong>
        </div>
      )}
      {w.due_date && (
        <p className="lbl">
          Frist {new Date(w.due_date).toLocaleDateString("de-DE")}
        </p>
      )}
      <label className={"drop " + (file ? "on" : "")}>
        <Paperclip />
        <span>
          {file || "Datei hierher ziehen oder auswählen"}
          <small>PDF, DOCX oder TXT · bis 10 MB</small>
        </span>
        <input
          aria-label="Nachweis anfügen"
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
      <h2>Feststellungen prüfen</h2>
      <p className="muted">
        Stimmen die Sachverhalte? Sie geben damit keine fachliche Bewertung
        frei.
      </p>
      <div className="findings">
        {(c.draft?.findings ?? []).map((f) => (
          <div className="finding" key={f.criterion_id}>
            <span className="lbl mono">{f.criterion_id}</span>
            <h3>{f.title}</h3>
              {f.finding && <p className="prose">{f.finding}</p>}
              {f.rationale && <p className="prose">{f.rationale}</p>}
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
      <h2>Ihre Rückmeldung</h2>
      <label>
        Sachliche Korrekturen
        <textarea
          rows={8}
          maxLength={4000}
          value={text}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <p className="lbl">Leer lassen, wenn alles stimmt.</p>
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
        {text.trim() ? "Korrekturen senden" : "Alles korrekt"} <ArrowRight />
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
      <span className="lbl">{PHASES[Math.min(phase, 4)]}</span>
      <h2 className="big">{step === "stopped" ? "Auftrag gestoppt" : text}</h2>
      <p className="muted">
        {step === "stopped"
          ? c.stopped?.reason || "Bitte wenden Sie sich an Ihren Prüfer."
          : "Sie müssen gerade nichts tun. Diese Seite aktualisiert sich selbst."}
      </p>
      {submitted > 0 && step !== "stopped" && (
        <p className="saved">
          <Check size={16} /> {submitted}{" "}
          {submitted === 1 ? "Thema eingereicht" : "Themen eingereicht"}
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
            <h2 className="big">Ihr Prüfbericht</h2>
            <p className="muted">
              Freigegeben von {report.assessor} am{" "}
              {new Date(report.senior_approved_at).toLocaleDateString("de-DE")}
            </p>
          </div>
        </div>
        <div className="block">
          <span className="lbl">Prüfumfang</span>
          <p className="prose">{report.scope}</p>
        </div>
        <div className="findings">
          {reviews.map(([id, f]) => (
            <div className="finding" key={id}>
              <div className="split">
                <span className="lbl mono">{id}</span>
                <span className={"chip " + rating(f.fulfillment)}>
                  {f.fulfillment}
                </span>
              </div>
              <h3>{title(id)}</h3>
              {f.finding && <p className="prose">{f.finding}</p>}
              {f.rationale && <p className="prose muted">{f.rationale}</p>}
            </div>
          ))}
        </div>
        {report.open_criteria?.length ? (
          <p className="lbl">
            Offene Kriterien: {report.open_criteria.join(", ")}
          </p>
        ) : null}
        {report.warning && <p className="lbl">{report.warning}</p>}
      </section>
      <aside className="card sheet side">
        <h2>Kurz zusammengefasst</h2>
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
                <small>{r[0].toUpperCase() + r.slice(1)}</small>
              </div>
            ),
          )}
        </div>
        <PdfDownload
          id={c.id}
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
                  <strong>Ich habe den Bericht gelesen</strong>
                  <small>Die Kenntnisnahme wird protokolliert.</small>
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
                Bericht zur Kenntnis nehmen <ArrowRight />
              </button>
            </div>
          ) : c.customer_decision?.at ? (
            <p className="saved">
              <Check size={16} /> Zur Kenntnis genommen am{" "}
              {new Date(c.customer_decision.at).toLocaleDateString("de-DE")}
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
  id,
  busy,
  act,
  endpoint,
  fee,
  setFee,
}: {
  id: string;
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
    ? "Der Zahlungs- und PDF-Status ist derzeit nicht abrufbar. Wir versuchen es erneut."
    : "Zahlungs- und PDF-Status wird geladen …"}</p>;
  if (!anchor)
    return (
      <p className="lbl note">
        Die PDF-Fassung stellt Ihr Prüfer mit der Freigabe bereit.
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
            ? "Auf Cardano verankert"
            : "Verankerung läuft"}{" "}
          · {short(anchor.hash)}
        </a>
      )}
      {anchor.state !== "anchored" ? (
        <p role="status">Die Bestätigung des PDF-Fingerprints auf Cardano Preprod steht aus.</p>
      ) : due && fee.state === "pending" ? (
        <div className="check static">
          <span className="spin" aria-hidden="true" />
          <span>
            <strong>Überweisung wird bestätigt</strong>
            <small>Auf Preprod meist unter einer Minute.</small>
          </span>
        </div>
      ) : due ? (
        <>
          <div className="amount">
            <span className="num">{fee.ada.toLocaleString("de-DE")}</span>
            <span className="muted">tADA Honorar</span>
          </div>
          <p className="lbl note">Cardano Preprod · Testzahlung zuzüglich Netzwerkgebühr</p>
          <details className="proof-details"><summary>Empfänger prüfen</summary>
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
            <Wallet /> Überweisen
          </button>
          <p className="lbl note">
            An {short(fee.address)}. Danach können Sie die PDF herunterladen.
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
          <Download /> PDF herunterladen
        </button>
      )}
      {fee.hash && (
        <a
          className="lbl mono"
          href={explorer(fee.hash)}
          target="_blank"
          rel="noreferrer"
        >
          Überweisung · {short(fee.hash)}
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
      name: c.client || c.name || "Ihr Prüfauftrag",
      status: "draft",
      revision: c.revision,
      reference: c.id,
      chain: {},
      digest: null,
      released: null,
      reviews: {},
      senior: personName(c.process?.team?.senior) || "Ihr Prüfteam",
      profile: {
        version: c.client || c.name || "Ihr Prüfauftrag",
        scope: c.scope || "Freigegebener Prüfumfang",
        questions: items.map(({ question, criterion }) => ({
          id: question.id,
          title: question.question,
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
        "Die Frage ist in dieser Veröffentlichung nicht mehr enthalten. Bitte laden Sie den Auftrag neu.",
      );
    if (!editableTask(entry.task))
      throw new Error("Diese Antwort wurde bereits eingereicht.");
    return entry;
  }
  const c = form(result);
  if (!c.profile.questions.length)
    return (
      <section className="card sheet">
        <p>Derzeit sind keine Fragen zur Bearbeitung veröffentlicht.</p>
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
              title: "Hinweise zur Pilotphase gelesen",
              text: PILOT_NOTE,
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
            throw new Error("Bitte PDF, DOCX oder TXT bis 10 MB auswählen.");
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
}: {
  rows: Summary[];
  busy: boolean;
  open: (id: string) => void;
  request: (data: { company: string; goal: string; note: string }) => void;
}) {
  return (
    <>
      <div className="pagehead">
        <div>
          <span className="lbl">Kundenbereich</span>
          <h1>Ihre Prüfaufträge</h1>
        </div>
      </div>
      <div className="columns">
        <section className="card sheet stage">
          {rows.length === 0 ? (
            <p className="muted">Noch kein Prüfauftrag vorhanden.</p>
          ) : (
            <ul className="caselist">
              {rows.map((c) => (
                <li key={c.id}>
                  <button className="caserow" onClick={() => open(c.id)}>
                    <span>
                      <span className="lbl mono">{c.id}</span>
                      <strong>
                        {c.client ||
                          c.product ||
                          c.service_label ||
                          "Prüfauftrag"}
                      </strong>
                      <small>
                        {c.next_action?.label || c.waiting_for || c.step_label}
                      </small>
                    </span>
                    <ArrowRight />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <aside className="card sheet side">
          <h2>Neuen Prüfauftrag anfragen</h2>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              request({
                company: String(f.get("company") || ""),
                goal: String(f.get("goal") || ""),
                note: String(f.get("note") || ""),
              });
            }}
          >
            <label>
              Unternehmen
              <input name="company" maxLength={160} required />
            </label>
            <label>
              Prüfleistung
              <select name="goal">
                <option>27001 Audit</option>
                <option>Third-Party-Assessment</option>
                <option>Lieferantenbewertung</option>
                <option>NIS2-Reifegrad</option>
              </select>
            </label>
            <label>
              Anmerkungen
              <textarea name="note" rows={4} maxLength={600} />
            </label>
            <div className="actions">
              <button className="btn p" disabled={busy}>
                Anfragen <ArrowRight />
              </button>
            </div>
          </form>
        </aside>
      </div>
    </>
  );
}
