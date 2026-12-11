import React, { useEffect, useState } from "react";
import {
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

  const phase = phaseOf(state);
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
  const next = !senior
    ? {
        mine: false,
        text:
          c.process?.waiting_for ||
          "Der zugeordnete Senior verantwortet die Freigabe.",
      }
    : state === "offer"
      ? { mine: true, text: "Prüfumfang und Fragen prüfen" }
      : state === "sent"
        ? { mine: false, text: "Der Kunde prüft seine Angaben" }
        : state === "accepted"
          ? { mine: true, text: "Kunde hat angenommen. Fragen freigeben" }
          : state === "questions"
            ? { mine: false, text: "Kunde beantwortet die Fragen" }
            : state === "review"
              ? { mine: true, text: "Antworten bewerten" }
              : state === "release"
                ? { mine: true, text: "Bericht freigeben" }
                : state === "participants"
                  ? { mine: false, text: "Kunde ergänzt die Ansprechperson" }
                  : state === "facts"
                    ? { mine: false, text: "Kunde prüft die Feststellungen" }
                    : state === "delivered"
                      ? { mine: false, text: "Bericht wurde übermittelt" }
                      : { mine: false, text: "Auftrag gestoppt" };
  return (
    <>
      <div className="pagehead">
        <div>
          <span className="lbl">
            Prüfauftrag · <span className="mono">{c.id}</span>
          </span>
          <h1>{c.client || c.name || "Prüfauftrag"}</h1>
          <div className="pillrow">
            {(c.services ?? []).map((s) => (
              <span className="chip mute" key={s}>
                {s}
              </span>
            ))}
          </div>
        </div>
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
      <nav className="assessor-tabs" aria-label="Fallbereiche">
        {assessorTabs.map((item) => (
          <button
            type="button"
            className="btn q"
            key={item}
            aria-current={tab === item ? "page" : undefined}
            onClick={() => selectTab(item)}
          >
            {item}
          </button>
        ))}
      </nav>
      <div className={"card nextstep" + (next.mine ? "" : " wait")}>
        <span className="dot">{next.mine ? <UserRound /> : <Clock />}</span>
        <div>
          <span className="lbl">
            {next.mine ? "Sie sind dran" : "Aktueller Stand"}
          </span>
          <strong>{next.text}</strong>
        </div>
      </div>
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
                <h2>Zuständigkeit</h2>
                <p>
                  {c.process?.waiting_for ||
                    "Der Senior entscheidet über Angebot und Freigabe."}
                </p>
                {result.viewer.case_role === "junior" && (
                  <button
                    className="btn p"
                    onClick={() => selectTab("Bewertung")}
                  >
                    Zur Bewertung
                  </button>
                )}
              </>
            ) : state === "sent" ? (
              <>
                <h2>Beim Kunden</h2>
                <p className="muted">
                  Der Kunde bestätigt die Angaben und kann direkt mit den Fragen beginnen.
                </p>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => edit(true)}
                >
                  Prüfumfang ändern
                </button>
              </>
            ) : state === "accepted" ? (
              <>
                <h2>Angebot angenommen</h2>
                <button
                  className="btn p big"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      setResult(await post("/publish/" + c.id));
                    }, "Fragen freigegeben.")
                  }
                >
                  <Send /> Fragen freigeben
                </button>
              </>
            ) : state === "questions" ? (
              <>
                <h2>Fragen beim Kunden</h2>
                <p className="muted">
                  {submitted} von {published.length} Themen eingereicht.
                </p>
              </>
            ) : state === "facts" ? (
              <>
                <h2>Faktenprüfung beim Kunden</h2>
                <p>
                  Die nächste Aufgabe erscheint, sobald der Kunde Rückmeldung
                  gegeben hat.
                </p>
              </>
            ) : (
              <p className="muted">{c.process?.waiting_for}</p>
            )}
            {status}
          </aside>
        </div>
      )}
      {tab === "Übersicht" && (
        <AssessorTeam
          result={result}
          endpoint={endpoint}
          setResult={setResult}
        />
      )}
    </>
  );
}

function Request({ c }: { c: Staff }) {
  const i = c.intake_input;
  const goals = Array.isArray(i?.requested_goals)
    ? i.requested_goals.join(", ")
    : i?.requested_goals;
  const open = (c.scope_feedback ?? []).filter((f) => f.status === "offen");
  return (
    <section className="card sheet stage">
      <div className="sech">
        <h2>Anfrage des Kunden</h2>
        <span className="lbl">{c.client}</span>
      </div>
      {open.map((f, n) => (
        <div className="block" key={n}>
          <span className="lbl">Rückfrage des Kunden</span>
          <p className="prose">{f.message}</p>
          {f.proposed_scope && (
            <p className="prose muted">{f.proposed_scope}</p>
          )}
        </div>
      ))}
      {goals && (
        <div className="block">
          <span className="lbl">Gewünschte Prüfleistung</span>
          <p className="prose">{goals}</p>
        </div>
      )}
      {(i?.customer_objective || c.order_message) && (
        <div className="block">
          <span className="lbl">Anmerkungen</span>
          <p className="prose">{i?.customer_objective || c.order_message}</p>
        </div>
      )}
      {c.customer_scope_input?.fields && <details><summary>Angaben des Kunden ansehen</summary>
        {Object.entries({client:"Unternehmen", objective:"Prüfziel", scope:"Gewünschter Umfang", company_description:"Unternehmensbeschreibung", exclusions:"Ausschlüsse", operation_context:"Betriebskontext", product:"Produkt"}).map(([field,label]) =>
          c.customer_scope_input?.fields[field] ? <p key={field}><strong>{label}</strong><br />{c.customer_scope_input.fields[field]}</p> : null)}
      </details>}
      {i?.customer_scope && (
        <div className="block">
          <span className="lbl">Gewünschter Umfang</span>
          <p className="prose">{i.customer_scope}</p>
        </div>
      )}
      {c.scope && (
        <div className="block">
          <span className="lbl">Prüfumfang</span>
          <p className="prose">{c.scope}</p>
        </div>
      )}
      {c.exclusions && (
        <div className="block">
          <span className="lbl">Nicht im Umfang</span>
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
        <h2>Fragebogen bereitstellen</h2>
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
          <label htmlFor="assessor-scope">Prüfumfang</label>
            <textarea id="assessor-scope"
              rows={7}
              required
              minLength={10}
              maxLength={4000}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              placeholder="Was genau wird geprüft? Standorte, Systeme, Prozesse."
            />
          <label>
            Nicht im Umfang
            <textarea
              rows={3}
              maxLength={4000}
              value={exclusions}
              onChange={(e) => setExclusions(e.target.value)}
            />
          </label>
          {c.process?.step === "auftrag_eingegangen" && (
            <label>
              Bericht bis
              <input
                type="date"
                required
                min={inDays(1)}
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </label>
          )}
          <section aria-label="Fragenauswahl">
            <h3>Fragen zum Prüfumfang</h3>
            {lookupError ? <p role="alert">{lookupError} <button type="button" className="btn q" onClick={() => retry(n => n + 1)}>Erneut laden</button></p> :
              readyFor !== scope ? <p role="status">Passende Fragen werden geladen …</p> : <>
                <p className="lbl">{selection.length} Fragen ausgewählt</p>
                {(c.criteria ?? []).filter(k => k.subquestions?.length).map(k => (
                  <details key={k.id}><summary>{k.title} · {k.subquestions!.filter(q => selection.includes(q.id)).length} ausgewählt</summary>
                    {k.subquestions!.map(q => <label key={q.id} className="check"><input type="checkbox" checked={selection.includes(q.id)} disabled={required.has(q.id)}
                      onChange={e => setSelection(ids => e.target.checked ? [...ids, q.id] : ids.filter(id => id !== q.id))} />
                      <span>{q.question}{required.has(q.id) && <small>Für diesen Prüfumfang erforderlich</small>}</span></label>)}
                  </details>))}
              </>}
          </section>
          {fee?.enabled && <p>Honorar · {fee.ada.toLocaleString("de-DE")} tADA beim PDF-Download</p>}
          <details open={hasFeedback || undefined}><summary>{hasFeedback ? "Offene Rückfrage beantworten" : "Nachricht an den Kunden ergänzen"}</summary><label>
            Nachricht an den Kunden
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
            <Send /> Fragebogen bereitstellen
          </button>
          {cancel && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={cancel}
            >
              Abbrechen
            </button>
          )}
          <p className="lbl note">
            {fee ? "Der Kunde bestätigt seine Angaben und beginnt direkt mit dem Fragebogen." : "Honorar wird geladen …"}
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
  const step = c.process?.step;
  const read = () =>
    api<Anchor>(endpoint("/release/" + c.id)).then((v) => setAnchor(v.report));
  useEffect(() => {
    void read().catch(() => {});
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
          throw Error("Der Bericht hat sich geändert. Bitte neu laden.");
      }
      if (proof?.state !== "anchored")
        throw Error("Die Bestätigung steht noch aus. Sobald sie vorliegt, können Sie den Bericht ohne neue Signatur übermitteln.");
      await api(endpoint("/release/" + c.id + "/deliver"), "POST", {});
      await read();
      await reload();
    }, "Bericht übermittelt. Der Kunde kann ihn ansehen und nach Zahlung als PDF herunterladen.");
  return (
    <div className="columns">
      <section className="card sheet stage">
        <div className="sech">
          <h2>Prüfbericht</h2>
          {report && <span className="lbl mono">{report.id}</span>}
        </div>
        {report || step === "senior_pruefung" ? (
          <div className="findings">
            {Object.entries(report?.reviews ?? Object.fromEntries(Object.entries(c.reviews ?? {}).filter(([, r]) =>
              r.state === "freigegeben" && !r.needs_review && r.scope_version === c.scope_version))).map(([id, f]) => (
              <div className="finding" key={id}>
                <div className="split">
                  <span className="lbl mono">{id}</span>
                  <span className="chip mute">{f.fulfillment}</span>
                </div>
                <h3>
                  {(report?.criteria_snapshot ?? c.criteria)?.find((q) => q.id === id)?.title ||
                    id}
                </h3>
                {f.finding && <p className="prose">{f.finding}</p>}
                {f.rationale && <p className="prose">{f.rationale}</p>}
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">
            Mit der Freigabe entsteht der Bericht aus Ihren Bewertungen.
          </p>
        )}
      </section>
      <aside className="card sheet side">
        <h2>{delivered && anchor?.hash ? "Freigegeben" : "Freigeben"}</h2>
        {anchor && (
          <div className="block">
            <span className="lbl">
              <FileText size={14} /> Fingerprint der PDF
            </span>
            <p className="mono">{short(anchor.fingerprint)}</p>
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
          </div>
        )}
        {!(delivered && anchor?.state === "anchored") && (
          <>
            <p className="muted">
              Die Freigabe erzeugt die PDF. Sie signieren den Fingerprint mit
              Ihrer Wallet. Nach der Bestätigung auf Cardano Preprod geht der Bericht an den Kunden.
            </p>
            {anchor?.state !== "pending" && anchor?.state !== "anchored" && (
              <WalletPick value={wallet} pick={pick} />
            )}
            <button
              className="btn p big"
              disabled={
                busy ||
                anchor?.state === "pending" ||
                (anchor?.state !== "anchored" &&
                  !wallets().length)
              }
              onClick={() => void release()}
            >
              <Check /> {anchor?.state === "pending" ? "Netzbestätigung ausstehend" :
                anchor?.state === "anchored" ? "Bericht übermitteln" : "Bericht freigeben"}
            </button>
          </>
        )}
        {status}
      </aside>
    </div>
  );
}
