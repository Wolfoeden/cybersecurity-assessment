import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CircleSlash,
  Clock,
  FileText,
  MessageSquare,
  Paperclip,
  Printer,
  UserRound,
  Wallet,
} from "lucide-react";
import { Questionnaire } from "./Questionnaire";
import type { CaseView } from "../shared/model";
import { api, message } from "./api";
import type {
  Escrow,
  CaseRecord,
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
  | "fee"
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
function stepOf(c: CaseRecord, escrow: Escrow | null): Step {
  const s = c.process?.step;
  if (s === "gestoppt") return "stopped";
  if (s === "beteiligte") return "participants";
  if (c.scope_review_status === "zur_kundenpruefung") return "scope";
  // The fee is in escrow before the first question.
  if (
    escrow?.enabled &&
    escrow.state !== "funded" &&
    s === "erhebung" &&
    (c.scope_client_confirmed || (c.tasks ?? []).length > 0)
  )
    return "fee";
  if ((c.tasks ?? []).some(editableTask)) return "questions";
  if (openWork(c).length) return "work";
  if (s === "faktenpruefung" && c.draft) return "facts";
  if (c.reports?.length) return "report";
  if (c.customer_input_editable) return "input";
  return "waiting";
}
function phaseOf(c: CaseRecord, step: Step) {
  if (step === "fee" || step === "scope") return 1;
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
function banner(step: Step, c: CaseRecord, escrow: Escrow | null) {
  const [who = "", what = ""] = (c.process?.waiting_for || "").split(" · ");
  const yours = (text: string) => ({
    mine: true,
    label: "Nächster Schritt · Sie sind dran",
    text,
  });
  if (step === "participants")
    return yours("Ansprechperson für die Prüfung benennen");
  if (step === "scope")
    return yours(
      escrow?.enabled && escrow.state === "open"
        ? "Umfang prüfen, bestätigen und das Honorar per Wallet hinterlegen"
        : "Prüfumfang lesen und bestätigen",
    );
  if (step === "fee" && escrow?.state === "pending")
    return {
      mine: false,
      label: "Transaktion ausstehend",
      text: "Ihre Einzahlung wird auf Cardano bestätigt",
    };
  if (step === "fee") return yours("Honorar per Wallet hinterlegen");
  if (step === "work") {
    const n = openWork(c).length;
    return yours(
      n === 1
        ? "Eine Rückfrage des Prüfteams beantworten"
        : n + " Rückfragen des Prüfteams beantworten",
    );
  }
  if (step === "facts")
    return yours("Feststellungen auf sachliche Richtigkeit prüfen");
  if (step === "report" && c.process?.step === "bericht_uebermittelt")
    return yours("Bericht lesen und zur Kenntnis nehmen");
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
  showList,
}: {
  result: CaseResult;
  endpoint: (path: string) => string;
  setResult: (v: CaseResult) => void;
  showList: () => void;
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
    [asking, ask] = useState(false),
    [escrow, setEscrow] = useState<Escrow | null>(null),
    [escrowLoaded, escrowDone] = useState(false),
    [wallet, pickWallet] = useState("");
  const c = result.case;
  const acked = Boolean(c.pilot_ack?.[result.viewer.id]);
  const step = stepOf(c, escrow);
  const phase = phaseOf(c, step);
  const escrowPath = endpoint("/escrow/" + c.id);
  const escrowAction = (action: string) =>
    endpoint("/escrow/" + c.id + "/" + action);
  const send: Send = async (suffix, body = {}) => {
    const cur = latest.current.case;
    const next = await api<CaseResult>(
      endpoint("/cases/" + cur.id + suffix),
      "POST",
      withRevision(body, cur.revision),
    );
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
  useEffect(() => {
    let active = true;
    api<Escrow>(escrowPath)
      .then((v) => active && setEscrow(v))
      .catch(() => active && setEscrow(null))
      .finally(() => active && escrowDone(true));
    return () => {
      active = false;
    };
  }, [c.id]);
  // A sent deposit is checked on Preprod until it is confirmed.
  useEffect(() => {
    if (escrow?.state !== "pending") return;
    let active = true;
    const id = setInterval(() => {
      api<Escrow>(escrowPath)
        .then((v) => active && setEscrow(v))
        .catch(() => {});
    }, 7000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [escrow?.state, c.id]);
  async function fund() {
    const entry = wallets().find(([k]) => k === (wallet || wallets()[0]?.[0]));
    if (!entry)
      throw Error("Bitte eine Cardano-Wallet für Preprod im Browser öffnen.");
    const w = await entry[1].enable();
    if ((await w.getNetworkId()) !== 0)
      throw Error("Bitte in der Wallet Cardano Preprod wählen.");
    const p = await api<{
      hash: string;
      unsigned: string;
      signed: string | null;
    }>(escrowAction("plan"), "POST", { address: await w.getChangeAddress() });
    let signed = p.signed;
    if (!signed) {
      const witness = await w.signTx(p.unsigned, true);
      signed = (
        await api<{ signed: string }>(escrowAction("witness"), "POST", {
          hash: p.hash,
          witness,
        })
      ).signed;
    }
    try {
      if ((await w.submitTx(signed)) !== p.hash)
        throw Error("Die Wallet meldet eine andere Transaktion.");
    } catch (e) {
      // Already submitted earlier: the status check below settles it.
      const v = await api<Escrow>(escrowPath);
      setEscrow(v);
      if (v.state === "open") throw e;
      return;
    }
    setEscrow(await api<Escrow>(escrowPath));
  }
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

  if (!escrowLoaded) return <p className="lbl">Wird geladen …</p>;
  if (step === "questions")
    return (
      <CustomerQuestionnaire
        key={c.id}
        result={result}
        latest={() => latest.current}
        send={send}
        acked={acked}
        done={() => inform("Antworten eingereicht.")}
      />
    );
  const next = banner(step, c, escrow);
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
            {escrow?.state === "funded" && (
              <span className="chip ok">Honorar hinterlegt</span>
            )}
          </div>
        </div>
        {step === "scope" && !asking ? (
          <button className="btn" onClick={() => ask(true)}>
            <MessageSquare /> Rückfrage zum Umfang
          </button>
        ) : (
          <button className="btn q" onClick={showList}>
            Alle Aufträge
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
        <ReportStep c={c} busy={busy} act={act} send={send} status={status} />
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
          ) : step === "fee" ? (
            <ScopeView c={c} confirmed />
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
            <Input
              c={c}
              acked={acked}
              busy={busy}
              act={act}
              send={send}
              ack={ack}
            />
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
                escrow={escrow}
                wallet={<WalletPick value={wallet} pick={pickWallet} />}
                confirm={() =>
                  act(
                    async () => {
                      await ack();
                      await send("/scope/confirm-customer");
                      if (escrow?.enabled && escrow.state === "open")
                        await fund();
                    },
                    escrow?.enabled
                      ? "Prüfumfang bestätigt, Einzahlung gesendet."
                      : "Prüfumfang bestätigt.",
                  )
                }
              />
            ) : step === "fee" && escrow ? (
              <FeePanel
                escrow={escrow}
                busy={busy}
                wallet={<WalletPick value={wallet} pick={pickWallet} />}
                pay={() => act(fund, "Einzahlung gesendet.")}
              />
            ) : step === "facts" ? (
              <FactFeedback busy={busy} act={act} send={send} />
            ) : step === "work" ? (
              <WorkEvidence
                key={openWork(c)[0].id}
                w={openWork(c)[0]}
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
  escrow,
  wallet,
  confirm,
}: {
  c: CaseRecord;
  acked: boolean;
  busy: boolean;
  senior: string;
  escrow: Escrow | null;
  wallet: React.ReactNode;
  confirm: () => void;
}) {
  const [ok, setOk] = useState(false),
    [consent, setConsent] = useState(acked);
  const pay = !!escrow?.enabled && escrow.state === "open";
  return (
    <>
      {pay ? (
        <FeeFacts escrow={escrow} />
      ) : (
        <>
          <h2>Bestätigen</h2>
          <p className="muted">
            Danach gibt {senior || "Ihr Prüfer"} den Umfang frei und stellt
            Ihnen die Fragen bereit.
          </p>
        </>
      )}
      {pay && wallet}
      <div className="checks">
        {!acked && <Consent checked={consent} set={setConsent} />}
        <label className="check">
          <input
            type="checkbox"
            checked={ok}
            onChange={(e) => setOk(e.target.checked)}
          />
          <span>
            <strong>
              {pay
                ? "Umfang, Ausschlüsse und Fristen bestätigen"
                : "Umfang und Ausschlüsse bestätigen"}
            </strong>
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
        disabled={busy || !ok || !consent || (pay && !wallets().length)}
        onClick={confirm}
      >
        {pay ? (
          <>
            <Wallet /> Bestätigen und Honorar hinterlegen
          </>
        ) : (
          <>
            Prüfumfang bestätigen <ArrowRight />
          </>
        )}
      </button>
      {pay && <PublicNote />}
    </>
  );
}

interface WalletApi {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  signTx(tx: string, partial: boolean): Promise<string>;
  submitTx(tx: string): Promise<string>;
}
type WalletEntry = { name?: string; enable(): Promise<WalletApi> };
function wallets() {
  return Object.entries(
    (window as Window & { cardano?: Record<string, WalletEntry> }).cardano ||
      {},
  ).filter(([, w]) => typeof w?.enable === "function");
}
const short = (a: string) =>
  a.length > 24 ? a.slice(0, 14) + "…" + a.slice(-6) : a;
const day = (ms: number) => new Date(ms).toLocaleDateString("de-DE");

function FeeFacts({ escrow }: { escrow: Escrow }) {
  return (
    <>
      <div className="sech">
        <h2>Honorar und Fristen</h2>
        <span className="chip info">Cardano Preprod</span>
      </div>
      <div className="amount">
        <span className="num">{escrow.ada.toLocaleString("de-DE")}</span>
        <span className="muted">tADA</span>
      </div>
      <dl className="facts">
        <dt>Lieferfrist</dt>
        <dd>
          {escrow.deliverBy
            ? day(escrow.deliverBy)
            : escrow.deliverDays + " Tage nach Einzahlung"}
        </dd>
        <dt>Annahmefrist</dt>
        <dd>
          {escrow.acceptBy
            ? day(escrow.acceptBy)
            : escrow.acceptDays + " Tage nach der Lieferfrist"}
        </dd>
        <dt>Empfänger</dt>
        <dd>XPORTAL für Ihren Prüfer</dd>
        <dt>Schiedsstelle</dt>
        <dd className="mono">{short(escrow.arbitrator)}</dd>
        <dt>Rückforderung</dt>
        <dd>Ohne Bericht zurück an Sie</dd>
      </dl>
    </>
  );
}

function PublicNote() {
  return (
    <p className="lbl note">
      Öffentlich auf Cardano: Referenz, Betrag, Fristen und Wallet-Adressen.
      Firmenname und Antworten bleiben privat.
    </p>
  );
}

function WalletPick({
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
        Keine Cardano-Wallet gefunden. Bitte eine Preprod-Wallet wie Lace oder
        Eternl im Browser öffnen und die Seite neu laden.
      </p>
    );
  if (list.length === 1)
    return (
      <div className="check static">
        <Wallet size={18} />
        <span>
          <strong>Wallet {list[0][1].name || list[0][0]}</strong>
          <small>Die Wallet zeigt Betrag und Gebühr vor dem Signieren.</small>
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

function FeePanel({
  escrow,
  busy,
  wallet,
  pay,
}: {
  escrow: Escrow;
  busy: boolean;
  wallet: React.ReactNode;
  pay: () => void;
}) {
  if (escrow.state === "pending")
    return (
      <>
        <FeeFacts escrow={escrow} />
        <div className="check static">
          <span className="spin" aria-hidden="true" />
          <span>
            <strong>Transaktion ausstehend</strong>
            <small>
              Die Bestätigung auf Preprod dauert meist unter einer Minute.
            </small>
          </span>
        </div>
        {escrow.hash && (
          <a
            className="lbl mono"
            href={"https://preprod.cexplorer.io/tx/" + escrow.hash}
            target="_blank"
            rel="noreferrer"
          >
            {short(escrow.hash)} ansehen
          </a>
        )}
      </>
    );
  return (
    <>
      <FeeFacts escrow={escrow} />
      {wallet}
      <button
        className="btn p big"
        disabled={busy || !wallets().length}
        onClick={pay}
      >
        <Wallet /> Honorar hinterlegen und signieren
      </button>
      <PublicNote />
    </>
  );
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
          <input name="client" defaultValue={f.client} maxLength={160} />
        </label>
        <label>
          Was soll die Prüfung klären?
          <textarea
            name="objective"
            rows={4}
            defaultValue={f.objective}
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
        <span className="chip mute">Rückfrage 1 von {items.length}</span>
        <span className="chip mute mono">
          {w.question_id || w.criterion_id}
        </span>
      </div>
      <h1 className="question">{w.title}</h1>
      {w.description && <p className="prose">{w.description}</p>}
      {w.assessor_reply && (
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
          disabled={busy || note.trim().length < 2}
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
  busy,
  act,
  send,
}: {
  w: WorkItem;
  busy: boolean;
  act: Act;
  send: Send;
}) {
  const [file, setFile] = useState("");
  return (
    <>
      <div className="split">
        <h2>Nachweis</h2>
        <span className="chip mute">{file ? "Angefügt" : "Optional"}</span>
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
            <p className="prose">{f.finding || f.rationale}</p>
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
}: {
  c: CaseRecord;
  busy: boolean;
  act: Act;
  send: Send;
  status: React.ReactNode;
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
        <button className="btn" onClick={() => window.print()}>
          <Printer /> Drucken oder als PDF speichern
        </button>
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
  result,
  latest,
  send,
  acked,
  done,
}: {
  result: CaseResult;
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
