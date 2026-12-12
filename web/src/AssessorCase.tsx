import { FeeLabel } from "./Invoices";
import { catalog } from "./catalog";
import { ReportFinding } from "./ReportFinding";
import { caseText } from "./caseText";
import { t } from "./locale";
import React, { useEffect, useState } from "react";
import {
  LayoutDashboard, ListChecks, Files, History, BookOpen,
  ArrowRight,
  Check,
  Clock,
  FileText,
  Send,
  UserRound,
} from "lucide-react";
import {
  AssessorDetails,
  AssessorTeam,
  assessorTabs,
  type AssessorTab,
} from "./AssessorDetails";
import { QuestionReviews } from "./QuestionReviews";
import { DeskActions, DeskDialog, DeskSlot } from "./DeskActions";
import { CaseEvidence } from "./CaseEvidence";
import { ReportSummary } from "./ReportSummary";
import "./review-desk.css";
import { ThirdPartyOverview } from "./ThirdPartyOverview";
import { CaseOverview } from "./CaseOverview";
import { waiting } from "./QuestionRequests";
import { AssessorReport } from "./AssessorReport";
import { useFee } from "./CustomerCase";
import { api, message } from "./api";
import type { Anchor, CaseResult } from "./caseTypes";
import { explorer, short, signAndSend, wallets, WalletPick } from "./Wallet";

// What the assessor sees of a case. One button per state:
// send the offer (questions follow the customer's acceptance), release the report.
type Staff = CaseResult["case"] & {
  services?: string[];
  order_message?: string;
  intake_input?: {
    requested_goals?: string | string[];
    requested_topics?: string | string[];
    customer_objective?: string;
    customer_scope?: string;
  };
  scope_feedback?: {
    status: string;
    message?: string;
    proposed_scope?: string;
  }[];
};
const PHASES = ["Anfrage", "Prüfumfang", "Fragen", "Bewertung", "Bericht"];
const inDays = (n: number) =>
  new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

function stateOf(c: Staff) {
  const step = c.process?.step ?? "";
  const scope = c.scope_review_status ?? "";
  if (step === "beteiligte" && scope === "fachlich_freigegeben")
    return "participants";
  if (step === "gestoppt") return "stopped";
  if (step === "faktenpruefung") return "facts";
  if (["bericht_uebermittelt", "abgeschlossen"].includes(step))
    return "delivered";
  if (
    [
      "senior_pruefung",
      "freigegeben",
      "bericht_uebermittelt",
      "abgeschlossen",
    ].includes(step)
  )
    return "release";
  if (["auftrag_eingegangen", "beteiligte", "erhebung"].includes(step)) {
    if (["", "entwurf", "aenderung_angefordert"].includes(scope))
      return "offer";
    if (scope === "zur_kundenpruefung") return "sent";
    if (scope === "kundenbestaetigt") return "accepted";
    if (
      step === "erhebung" &&
      (c.tasks ?? []).some((t) => ["eingereicht", "geprüft"].includes(t.status))
    )
      return "review";
    return "questions";
  }
  return "review";
}
const phaseOf = (s: string) =>
  ({
    offer: 0,
    sent: 1,
    accepted: 1,
    questions: 2,
    review: 3,
    facts: 3,
    participants: 1,
    release: 4,
    delivered: 4,
  })[s] ?? 0;

export function AssessorCase({
  result,
  endpoint,
  setResult,
  workspace,
}: {
  result: CaseResult;
  endpoint: (path: string) => string;
  setResult: (v: CaseResult) => void;
  workspace: () => void;
}) {
  const c = result.case as Staff;
  const [actionHost, actions] = useState<HTMLDivElement|null>(null);
  const bar=React.useRef<HTMLDivElement>(null);
  const [focusQuestion, focus] = useState<{ id: string } | null>(null);
  const state = stateOf(c);
  const [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [notice, inform] = useState(""),
    [editing, edit] = useState(false),
    [tab, selectTab] = useState<AssessorTab>("Übersicht");
  const senior = result.viewer.case_role === "senior";
  const canRelease = senior && ["release", "delivered"].includes(state);
  const published = (c.tasks ?? []).filter((t) => t.status !== "Entwurf");
  const submitted = published.filter((t) =>
    ["eingereicht", "geprüft"].includes(t.status),
  ).length;
  async function act(work: () => Promise<void>, done: string) {
    lock(true);
    fail("");
    inform("");
    try {
      await work();
      inform(done);
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  const post = (path: string, body: object = {}) =>
    api<CaseResult>(endpoint(path), "POST", body);
  const reload = async () =>
    setResult(await api<CaseResult>(endpoint("/cases/" + c.id)));
  // While the customer is on the move, the page refreshes itself.
  useEffect(() => {
    if (!["sent", "questions", "facts", "participants"].includes(state) && !c.work_items?.some(waiting)) return;
    let active = true;
    const id = setInterval(async () => {
      try {
        const fresh = await api<CaseResult>(endpoint("/cases/" + c.id));
        if (active && fresh.case.revision > c.revision) setResult(fresh);
      } catch { /* Retry on the next interval. */ }
    }, 20000);
    return () => { active = false; clearInterval(id); };
  }, [state, c.id, c.revision]);

  const direct=!!c.third_party;
  useEffect(()=>{
    if (tab!=="Bewertung" && bar.current && bar.current.getBoundingClientRect().top<=1)
      bar.current.scrollIntoView({block:"start"});
  },[tab]);
  const phase=direct?Math.max(0,phaseOf(state)-2):phaseOf(state);
  const phases=PHASES;
  const tabs:readonly AssessorTab[]=direct ? ["Übersicht","Bewertung","Nachweise","Bericht","Prüfspur"] : assessorTabs;
  const icons={Übersicht:LayoutDashboard, Bewertung:ListChecks, Nachweise:Files, Bericht:FileText, Prüfspur:History, Fragen:BookOpen};
  const goToQuestion=(id:string)=>{focus({id});selectTab("Bewertung")};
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
  const next = !senior
    ? {
        mine: false,
        text:
          catalog(c.process?.waiting_for) ||
          t("Der zugeordnete Senior verantwortet die Freigabe.", "The assigned Senior Assessor is responsible for approval."),
      }
    : state === "offer"
      ? { mine: true, text: t("Prüfumfang und Fragen prüfen", "Review the scope and questions") }
      : state === "sent"
        ? { mine: false, text: t("Der Kunde prüft seine Angaben", "The customer is checking their details") }
        : state === "accepted"
          ? { mine: true, text: t("Kunde hat angenommen. Fragen freigeben", "The customer accepted the offer. Release the questions.") }
          : state === "questions"
            ? { mine: false, text: t("Kunde beantwortet die Fragen", "The customer is answering the questions") }
            : state === "review"
              ? { mine: true, text: t("Antworten bewerten", "Review answers") }
              : state === "release"
                ? { mine: true, text: t("Bericht freigeben", "Release report") }
                : state === "participants"
                  ? { mine: false, text: t("Kunde ergänzt die Ansprechperson", "The customer is adding a contact") }
                  : state === "facts"
                    ? { mine: false, text: t("Kunde prüft die Feststellungen", "The customer is checking the findings") }
                    : state === "delivered"
                      ? { mine: false, text: t("Bericht wurde übermittelt", "Report sent") }
                      : { mine: false, text: t("Auftrag gestoppt", "Assessment stopped") };
  return (
    <DeskSlot.Provider value={actionHost}>
      <div className={direct?"desk-title":"pagehead"}>
        <div>
          <span className="lbl">
            {direct?t("Third-Party-Assessment ·","Third-party assessment ·"):t("Prüfauftrag ·", "Assessment ·")} <span className="mono">{c.id}</span>
          </span>
          <h1>{c.client || c.name || t("Prüfauftrag", "Assessment")}</h1>
          {direct ? null :
          <div className="pillrow">
            {(c.services ?? []).map((s) => (
              <span className="chip mute" key={catalog(caseText(s))}>
                {catalog(caseText(s))}
              </span>
            ))}
          </div>}
        </div>
        {direct && <span className="desk-role"><UserRound size={16}/>{senior?t("Senior-Prüfer","Senior assessor"):result.viewer.case_role==="junior"?t("Junior-Prüfer","Junior assessor"):t("Administration","Administration")}</span>}
      </div>
      {!direct && <ol className="phasebar" aria-label={t("Ablauf", "Progress")}>
        {phases.map((p, i) => (
          <li
            key={caseText(p)}
            className={i < phase ? "done" : i === phase ? "now" : ""}
            aria-current={i === phase ? "step" : undefined}
          >
            <i />
            <span>{caseText(p)}</span>
          </li>
        ))}
      </ol>}
      <div className={direct?"desk-bar":"legacy-case-bar"} ref={bar}>
      <nav className={direct?"desk-tabs":"assessor-tabs"} aria-label={t("Fallbereiche", "Case sections")}>
        {tabs.map((item) => (
          <button
            type="button"
            className="btn q"
            key={item}
            aria-current={tab === item ? "page" : undefined}
            onClick={() => {if(item==="Bewertung")focus(null);selectTab(item)}}
          >
            {direct && React.createElement(icons[item],{size:18,"aria-hidden":true})}
            {direct && item==="Bewertung"?t("Antworten prüfen","Review answers"):caseText(item)}
            {direct && item==="Nachweise" && <span aria-hidden="true">{c.evidence?.length??0}</span>}
          </button>
        ))}
      </nav>
      <div className="desk-actions" ref={actions}/>
      </div>
      {!direct && <div className={"card nextstep" + (next.mine ? "" : " wait")}>
        <span className="dot">{next.mine ? <UserRound /> : <Clock />}</span>
        <div>
          <span className="lbl">
            {next.mine ? t("Sie sind dran", "Your turn") : t("Aktueller Stand", "Current status")}
          </span>
          <strong>{next.text}</strong>
        </div>
      </div>}
      {direct && tab==="Übersicht" ? <>
        <ThirdPartyOverview c={c} senior={senior} review={goToQuestion} evidence={()=>selectTab("Nachweise")}
          team={<AssessorTeam result={result} endpoint={endpoint} setResult={setResult} />}
          report={()=>selectTab("Bericht")} />
        {status}
      </> : direct && tab==="Nachweise" ? <CaseEvidence c={c} endpoint={endpoint} review={goToQuestion}/> : <>
      {tab === "Übersicht" && <CaseOverview c={c} open={id => { focus({ id }); selectTab("Bewertung"); }} />}
      {tab === "Bewertung" || tab === "Übersicht" && state === "review" && c.process?.step !== "ueberarbeitung" ? (
        <QuestionReviews result={result} endpoint={endpoint} update={setResult} focus={focusQuestion} report={() => selectTab("Bericht")} />
      ) : (tab === "Bericht" && !canRelease || tab === "Übersicht" && c.process?.step === "ueberarbeitung") ? (
        <AssessorReport result={result} endpoint={endpoint} update={setResult} review={() => selectTab("Bewertung")} />
      ) : tab !== "Übersicht" ? (
        tab === "Bericht" && canRelease ? (
          <Release
            c={c}
            endpoint={endpoint}
            busy={busy}
            act={act}
            reload={reload}
            status={status}
          />
        ) : (
          <AssessorDetails
            tab={tab}
            result={result}
            endpoint={endpoint}
            workspace={workspace}
          />
        )
      ) : senior && (state === "offer" || editing) ? (
        <OfferForm
          c={c}
          endpoint={endpoint}
          busy={busy}
          status={status}
          cancel={editing ? () => edit(false) : undefined}
          submit={(f) =>
            void act(async () => {
              setResult(await post("/cases/" + c.id + "/questionnaire/prepare", { ...f, expected_revision: c.revision }));
              edit(false);
            }, "Fragebogen bereitgestellt.")
          }
        />
      ) : canRelease ? (
        <Release
          c={c}
          endpoint={endpoint}
          busy={busy}
          act={act}
          reload={reload}
          status={status}
        />
      ) : (
        <div className="columns">
          <Request c={c} />
          <aside className="card sheet side">
            {!senior ? (
              <>
                <h2>{t("Zuständigkeit", "Responsibility")}</h2>
                <p>
                  {catalog(c.process?.waiting_for) ||
                    t("Der Senior entscheidet über Angebot und Freigabe.", "The Senior Assessor decides on the offer and report release.")}
                </p>
                {result.viewer.case_role === "junior" && (
                  <button
                    className="btn p"
                    onClick={() => selectTab("Bewertung")}
                  >
                    {t("Zur Bewertung", "Go to review")}
                  </button>
                )}
              </>
            ) : state === "sent" ? (
              <>
                <h2>{t("Beim Kunden", "With the customer")}</h2>
                <p className="muted">
                  {t("Der Kunde bestätigt die Angaben und kann direkt mit den Fragen beginnen.", "The customer can start answering questions as soon as they confirm their details.")}
                </p>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => edit(true)}
                >
                  {t("Prüfumfang ändern", "Edit scope")}
                </button>
              </>
            ) : state === "accepted" ? (
              <>
                <h2>{t("Angebot angenommen", "Offer accepted")}</h2>
                <button
                  className="btn p big"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      setResult(await post("/publish/" + c.id));
                    }, "Fragen freigegeben.")
                  }
                >
                  <Send /> {t("Fragen freigeben", "Release questions")}
                </button>
              </>
            ) : state === "questions" ? (
              <>
                <h2>{t("Fragen beim Kunden", "Awaiting answers")}</h2>
                <p className="muted">
                  {submitted} {t("von", "of")} {published.length} {t("Themen eingereicht.", "topics submitted.")}
                </p>
              </>
            ) : state === "facts" ? (
              <>
                <h2>{t("Faktenprüfung beim Kunden", "Customer fact-check")}</h2>
                <p>
                  {t("Die nächste Aufgabe erscheint, sobald der Kunde Rückmeldung gegeben hat.", "Your next task will appear when the customer replies.")}
                </p>
              </>
            ) : (
              <p className="muted">{catalog(c.process?.waiting_for)}</p>
            )}
            {status}
          </aside>
        </div>
      )}
      </>}
      {tab === "Übersicht" && !direct && (
        <AssessorTeam
          result={result}
          endpoint={endpoint}
          setResult={setResult}
        />
      )}
    </DeskSlot.Provider>
  );
}

function Request({ c }: { c: Staff }) {
  const i = c.intake_input;
  const goals = Array.isArray(i?.requested_goals)
    ? i.requested_goals.map(catalog).join(", ")
    : i?.requested_goals?.split(/\r?\n/).map(catalog).join("\n");
  const open = (c.scope_feedback ?? []).filter((f) => f.status === "offen");
  return (
    <section className="card sheet stage">
      <div className="sech">
        <h2>{t("Anfrage des Kunden", "Customer request")}</h2>
        <span className="lbl">{c.client}</span>
      </div>
      {open.map((f, n) => (
        <div className="block" key={n}>
          <span className="lbl">{t("Rückfrage des Kunden", "Customer question")}</span>
          <p className="prose">{f.message}</p>
          {f.proposed_scope && (
            <p className="prose muted">{f.proposed_scope}</p>
          )}
        </div>
      ))}
      {goals && (
        <div className="block">
          <span className="lbl">{t("Gewünschte Prüfleistung", "Requested assessment")}</span>
          <p className="prose">{goals}</p>
        </div>
      )}
      {(i?.customer_objective || c.order_message) && (
        <div className="block">
          <span className="lbl">{t("Anmerkungen", "Notes")}</span>
          <p className="prose">{i?.customer_objective || c.order_message}</p>
        </div>
      )}
      {c.customer_scope_input?.fields && <details><summary>{t("Angaben des Kunden ansehen", "View customer details")}</summary>
        {Object.entries({client:t("Unternehmen", "Company"), objective:t("Prüfziel", "Assessment objective"), scope:t("Gewünschter Umfang", "Requested scope"), company_description:t("Unternehmensbeschreibung", "Company description"), exclusions:t("Ausschlüsse", "Exclusions"), operation_context:t("Betriebskontext", "Operating environment"), product:t("Produkt", "Product")}).map(([field,label]) =>
          c.customer_scope_input?.fields[field] ? <p key={field}><strong>{label}</strong><br />{c.customer_scope_input.fields[field]}</p> : null)}
      </details>}
      {i?.customer_scope && (
        <div className="block">
          <span className="lbl">{t("Gewünschter Umfang", "Requested scope")}</span>
          <p className="prose">{i.customer_scope}</p>
        </div>
      )}
      {c.scope && (
        <div className="block">
          <span className="lbl">{t("Prüfumfang", "Scope")}</span>
          <p className="prose">{c.scope}</p>
        </div>
      )}
      {c.exclusions && (
        <div className="block">
          <span className="lbl">{t("Nicht im Umfang", "Out of scope")}</span>
          <p className="prose">{c.exclusions}</p>
        </div>
      )}
    </section>
  );
}

function OfferForm({
  c, endpoint,
  busy,
  status,
  cancel,
  submit,
}: {
  c: Staff;
  endpoint: (path: string) => string;
  busy: boolean;
  status: React.ReactNode;
  cancel?: () => void;
  submit: (f: {
    scope: string;
    exclusions: string;
    question_ids: string[];
    deadline: string;
    message: string;
  }) => void;
}) {
  type Option = { id: string; required: boolean; reason: string | null };
  const [options, setOptions] = useState<Option[]>([]);
  const [selection, setSelection] = useState<string[]>([]);
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState("");
  const [attempt, retry] = useState(0);
  const [scope, setScope] = useState(
    c.scope || c.customer_scope_input?.fields?.scope || c.intake_input?.customer_scope || c.intake_input?.customer_objective || c.objective || "",
  );
  const [exclusions, setExclusions] = useState(c.exclusions || "");
  const [deadline, setDeadline] = useState(
    c.order_deadline?.slice(0, 10) || inDays(30),
  );
  const [note, setNote] = useState("");
  const hasFeedback = c.scope_feedback?.some(item => item.status === "offen");
  const [fee] = useFee(endpoint, c.id);
  const optionsUrl = endpoint("/cases/" + c.id + "/questionnaire/options");
  useEffect(() => {
    let current = true;
    setReadyFor(null);
    setLookupError("");
    const timeout = setTimeout(async () => {
      try {
        const items = await api<Option[]>(optionsUrl, "POST", { scope });
        if (!current) return;
        setOptions(items);
        const previous = c.scope_publish_on_confirm?.question_ids;
        setSelection(previous && c.scope === scope ? previous : items.filter(q => q.required || q.reason).map(q => q.id));
        setReadyFor(scope);
      } catch (e) {
        if (current) setLookupError(message(e));
      }
    }, 250);
    return () => { current = false; clearTimeout(timeout); };
  }, [scope, optionsUrl, c.revision, attempt]);
  const required = new Set(options.filter(q => q.required).map(q => q.id));

  return (
    <div className="columns">
      <section className="card sheet stage">
        <h2>{t("Fragebogen bereitstellen", "Share questionnaire")}</h2>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            submit({
              scope: scope.trim(),
              exclusions: exclusions.trim(),
              deadline,
              question_ids: selection,
              message: note.trim(),
            });
          }}
        >
          <label htmlFor="assessor-scope">{t("Prüfumfang", "Scope")}</label>
            <textarea id="assessor-scope"
              rows={7}
              required
              minLength={10}
              maxLength={4000}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              placeholder={t("Was genau wird geprüft? Standorte, Systeme, Prozesse.", "Which sites, systems and processes are in scope?")}
            />
          <label>
            {t("Nicht im Umfang", "Out of scope")}
            <textarea
              rows={3}
              maxLength={4000}
              value={exclusions}
              onChange={(e) => setExclusions(e.target.value)}
            />
          </label>
          {c.process?.step === "auftrag_eingegangen" && (
            <label>
              {t("Bericht bis", "Report due")}
              <input
                type="date"
                required
                min={inDays(1)}
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </label>
          )}
          <section aria-label={t("Fragenauswahl", "Question selection")}>
            <h3>{t("Fragen zum Prüfumfang", "Questions in scope")}</h3>
            {lookupError ? <p role="alert">{lookupError} <button type="button" className="btn q" onClick={() => retry(n => n + 1)}>{t("Erneut laden", "Reload")}</button></p> :
              readyFor !== scope ? <p role="status">{t("Passende Fragen werden geladen …", "Loading relevant questions …")}</p> : <>
                <p className="lbl">{selection.length} {t("Fragen ausgewählt", "questions selected")}</p>
                {(c.criteria ?? []).filter(k => k.subquestions?.length).map(k => (
                  <details key={k.id}><summary>{catalog(k.title)} · {k.subquestions!.filter(q => selection.includes(q.id)).length} {t("ausgewählt", "selected")}</summary>
                    {k.subquestions!.map(q => <label key={q.id} className="check"><input type="checkbox" checked={selection.includes(q.id)} disabled={required.has(q.id)}
                      onChange={e => setSelection(ids => e.target.checked ? [...ids, q.id] : ids.filter(id => id !== q.id))} />
                      <span>{catalog(q.question)}{required.has(q.id) && <small>{t("Für diesen Prüfumfang erforderlich", "Required for this scope")}</small>}</span></label>)}
                  </details>))}
              </>}
          </section>
          {fee?.enabled && <p>{t("Honorar ·", "Fee ·")} <FeeLabel fee={fee}/> {t("beim PDF-Download", "on PDF download")}</p>}
          <details open={hasFeedback || undefined}><summary>{hasFeedback ? t("Offene Rückfrage beantworten", "Answer the open question") : t("Nachricht an den Kunden ergänzen", "Add a message for the customer")}</summary><label>
            {t("Nachricht an den Kunden", "Message for the customer")}
            <textarea
              rows={3}
              maxLength={1500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label></details>
          <button
            className="btn p big"
            disabled={busy || !fee || scope.trim().length < 10 || readyFor !== scope || !selection.length || (hasFeedback && note.trim().length < 8)}
          >
            <Send /> {t("Fragebogen bereitstellen", "Share questionnaire")}
          </button>
          {cancel && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={cancel}
            >
              {t("Abbrechen", "Cancel")}
            </button>
          )}
          <p className="lbl note">
            {fee ? t("Der Kunde bestätigt seine Angaben und beginnt direkt mit dem Fragebogen.", "The customer can start the questionnaire as soon as they confirm their details.") : t("Honorar wird geladen …", "Loading fee …")}
          </p>
        </form>
        {status}
      </section>
      <Request c={c} />
    </div>
  );
}

// At release the assessor anchors the fingerprint of the report PDF with a wallet.
function Release({
  c,
  endpoint,
  busy,
  act,
  reload,
  status,
}: {
  c: Staff;
  endpoint: (path: string) => string;
  busy: boolean;
  act: (work: () => Promise<void>, done: string) => Promise<void>;
  reload: () => Promise<void>;
  status: React.ReactNode;
}) {
  const [anchor, setAnchor] = useState<Anchor["report"]>(null);
  const [wallet, pick] = useState("");
  const [panel,showPanel]=useState(false);
  const [loading,setLoading]=useState(true);
  const [readError,setReadError]=useState("");
  const step = c.process?.step;
  const read = () =>
    api<Anchor>(endpoint("/release/" + c.id)).then((v) => setAnchor(v.report));
  useEffect(() => {
    setLoading(true);
    void read().catch(e=>setReadError(message(e))).finally(()=>setLoading(false));
  }, [c.id]);
  useEffect(() => {
    if (anchor?.state !== "pending") return;
    const id = setInterval(() => void read().catch(() => {}), 7000);
    return () => clearInterval(id);
  }, [anchor?.state]);
  const report = (c.reports ?? []).at(-1);
  const delivered = step === "bericht_uebermittelt" || step === "abgeschlossen";
  const release = () =>
    act(async () => {
      const prepared = await api<Anchor>(
        endpoint("/release/" + c.id),
        "POST",
        {},
      );
      setAnchor(prepared.report);
      if (prepared.report?.state === "open")
        await signAndSend(
          wallet,
          (address) =>
            api(endpoint("/release/" + c.id + "/plan"), "POST", { address }),
          (hash, witness) =>
            api(endpoint("/release/" + c.id + "/witness"), "POST", {
              hash,
              witness,
            }),
        );
      let proof = prepared.report;
      for (let attempt = 0; proof?.state !== "anchored" && attempt < 12; attempt++) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, 6000));
        proof = (await api<Anchor>(endpoint("/release/" + c.id))).report;
        setAnchor(proof);
        if (!proof || proof.fingerprint !== prepared.report?.fingerprint)
          throw Error(t("Der Bericht hat sich geändert. Bitte neu laden.", "The report has changed. Please reload it."));
      }
      if (proof?.state !== "anchored")
        throw Error(t("Die Bestätigung steht noch aus. Sobald sie vorliegt, können Sie den Bericht ohne neue Signatur übermitteln.", "Confirmation is pending. Once confirmed, you can send the report without signing again."));
      await api(endpoint("/release/" + c.id + "/deliver"), "POST", {});
      await read();
      await reload();
      showPanel(false);
    }, "Bericht übermittelt. Der Kunde kann ihn ansehen und nach Zahlung als PDF herunterladen.");
  const anchored=anchor?.state==="anchored";
  const pending=anchor?.state==="pending";
  const caption=delivered?t("PDF-Nachweis","PDF proof"):busy?t("Freigabe läuft …","Releasing…"):
    pending?t("Netzbestätigung ausstehend","Awaiting confirmation"):anchored?t("Bericht übermitteln","Send report"):
    t("Bericht freigeben","Release report");
  const releaseReviews=report?.reviews ?? Object.fromEntries(Object.entries(c.reviews??{}).filter(([,r])=>
    r.state==="freigegeben" && !r.needs_review && r.scope_version===c.scope_version));
  return (
    <section className="card sheet desk-report">
      <DeskActions>
        <button type="button" className={"btn "+(delivered||pending?"q":"p")} aria-haspopup="dialog"
          onClick={()=>showPanel(true)} disabled={loading}>
          {delivered?<FileText size={17}/>:pending?<Clock size={17}/>:anchored?<Send size={17}/>:<Check size={17}/>} {caption}
        </button>
      </DeskActions>
      {panel && <DeskDialog title={caption} close={()=>showPanel(false)}>
        <p><strong>{c.client}</strong> · {c.id}</p>
        {readError && <p role="alert">{readError} <button type="button" className="desk-link" onClick={()=>void read().then(()=>setReadError("")).catch(e=>setReadError(message(e)))}>{t("Erneut laden","Retry")}</button></p>}
        {anchor && <div className="desk-proof">
          <span className="lbl">{t("Fingerprint der PDF","PDF fingerprint")}</span>
          <p className="mono">{anchor.fingerprint}</p>
          {anchor.hash&&<a href={explorer(anchor.hash)} target="_blank" rel="noreferrer">
            {anchored?t("Auf Cardano verankert","Recorded on Cardano"):t("Verankerung läuft","Recording on Cardano")} · {short(anchor.hash)}
          </a>}
        </div>}
        {delivered&&!anchor&&!readError&&<p>{t("Für diesen Bericht liegt kein Wallet-Beleg vor.","No wallet proof is available for this report.")}</p>}
        {!delivered && !readError && <>
          <p className="muted">{anchored?t("Der Fingerprint ist bestätigt. Senden Sie den Bericht jetzt an das Unternehmen.","The fingerprint is confirmed. Send the report to the company now."):
            pending?t("Die Bestätigung auf Cardano Preprod steht noch aus. Eine zweite Signatur ist nicht nötig.","Awaiting confirmation on Cardano Preprod. No second signature is needed."):
            t("Sie geben den Prüfbericht frei. Die PDF wird erstellt und Sie signieren ihren Fingerprint mit Ihrer Wallet. Nach Bestätigung auf Cardano Preprod wird der Bericht übermittelt.","Release the report to generate the PDF. Sign its fingerprint with your wallet. The report is sent once Cardano Preprod confirms it.")}</p>
          {!pending&&!anchored&&<WalletPick value={wallet} pick={pick}/>}
          {!pending && <button className="btn p" disabled={busy||(!anchored&&!wallets().length)}
            onClick={()=>void release()}>{anchored?t("Jetzt übermitteln","Send now"):t("Freigeben und signieren","Release and sign")}</button>}
        </>}
        {status}
      </DeskDialog>}
      {!panel && status}
      <div className="sech">
        <h2>{t("Prüfbericht","Assessment report")}</h2>
        {report && <span className="lbl mono">{report.id}</span>}
      </div>
      {c.third_party && <ReportSummary criteria={report?.criteria_snapshot ?? c.criteria ?? []} openCriteria={report?.open_criteria} reviews={releaseReviews}/>}
      {report || step==="senior_pruefung" ?
        <div className="findings">
          {Object.entries(releaseReviews).map(([id,f])=>
            <details className="finding" key={id} open={!c.third_party||undefined}>
              <summary>{catalog((report?.criteria_snapshot??c.criteria)?.find(q=>q.id===id)?.title)||id}
                {!c.third_party && <span className="chip mute">{caseText(f.fulfillment)}</span>}
              </summary>
              <ReportFinding review={f}/>
            </details>)}
        </div>:<p className="muted">{t("Mit der Freigabe entsteht der Bericht aus Ihren Bewertungen.","Releasing the report compiles your reviews into the final document.")}</p>}
    </section>
  );
}
