import React, { useEffect, useState } from "react";
import { ArrowRight, Check, Clock, FileText, Send, UserRound } from "lucide-react";
import { api, message } from "./api";
import type { Anchor, CaseResult } from "./caseTypes";
import { explorer, short, signAndSend, wallets, WalletPick } from "./Wallet";

// What the assessor sees of a case. One button per state:
// send the offer (questions follow the customer's acceptance), release the report.
type Staff = CaseResult["case"] & {
  services?: string[];
  order_message?: string;
  intake_input?: {
    requested_goals?: string[];
    requested_topics?: string[];
    customer_objective?: string;
    customer_scope?: string;
  };
  scope_feedback?: { status: string; message?: string; proposed_scope?: string }[];
};
const PHASES = ["Anfrage", "Angebot", "Fragen", "Bewertung", "Bericht"];
const inDays = (n: number) =>
  new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

function stateOf(c: Staff) {
  const step = c.process?.step ?? "";
  const scope = c.scope_review_status ?? "";
  if (step === "gestoppt") return "stopped";
  if (["senior_pruefung", "freigegeben", "bericht_uebermittelt", "abgeschlossen"].includes(step))
    return "release";
  if (["auftrag_eingegangen", "beteiligte", "erhebung"].includes(step)) {
    if (["", "entwurf", "aenderung_angefordert"].includes(scope)) return "offer";
    if (scope === "zur_kundenpruefung") return "sent";
    if (scope === "kundenbestaetigt") return "accepted";
    if (step === "erhebung" && (c.tasks ?? []).some((t) => t.status === "eingereicht"))
      return "review";
    return "questions";
  }
  return "review";
}
const phaseOf = (s: string) =>
  ({ offer: 0, sent: 1, accepted: 1, questions: 2, review: 3, release: 4 })[s] ?? 0;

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
  const state = stateOf(c);
  const [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [notice, inform] = useState(""),
    [editing, edit] = useState(false);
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
    if (!["sent", "questions"].includes(state)) return;
    const id = setInterval(() => void reload().catch(() => {}), 20000);
    return () => clearInterval(id);
  }, [state, c.id]);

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
  const next =
    state === "offer"
      ? { mine: true, text: "Prüfumfang festlegen und Angebot senden" }
      : state === "sent"
        ? { mine: false, text: "Angebot liegt beim Kunden" }
        : state === "accepted"
          ? { mine: true, text: "Kunde hat angenommen. Fragen freigeben" }
          : state === "questions"
            ? { mine: false, text: "Kunde beantwortet die Fragen" }
            : state === "review"
              ? { mine: true, text: "Antworten bewerten" }
              : state === "release"
                ? { mine: true, text: "Bericht freigeben" }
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
        <button className="btn q" disabled={busy} onClick={workspace}>
          Prüfarbeitsplatz <ArrowRight size={16} />
        </button>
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
          <span className="lbl">
            {next.mine ? "Nächster Schritt · Sie sind dran" : "Im Moment beim Kunden"}
          </span>
          <strong>{next.text}</strong>
        </div>
      </div>
      {state === "offer" || editing ? (
        <OfferForm
          c={c}
          busy={busy}
          status={status}
          cancel={editing ? () => edit(false) : undefined}
          submit={(f) =>
            void act(async () => {
              setResult(await post("/offer/" + c.id, f));
              edit(false);
            }, "Angebot gesendet. Nimmt der Kunde an, sieht er sofort die Fragen.")
          }
        />
      ) : state === "release" ? (
        <Release c={c} endpoint={endpoint} busy={busy} act={act} reload={reload} status={status} />
      ) : (
        <div className="columns">
          <Request c={c} />
          <aside className="card sheet side">
            {state === "sent" ? (
              <>
                <h2>Angebot gesendet</h2>
                <p className="muted">
                  Sobald der Kunde annimmt, sieht er die Fragen. Sie müssen
                  nichts weiter tun.
                </p>
                <button className="btn" disabled={busy} onClick={() => edit(true)}>
                  Angebot ändern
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
                  {(c.tasks ?? []).filter((t) => t.status === "eingereicht").length} von{" "}
                  {(c.tasks ?? []).length} Themen eingereicht.
                </p>
              </>
            ) : state === "review" ? (
              <>
                <h2>Antworten liegen vor</h2>
                <p className="muted">
                  Bewertung und Berichtsentwurf im Prüfarbeitsplatz. Die
                  Freigabe mit Fingerprint machen Sie danach hier.
                </p>
                <button className="btn p big" disabled={busy} onClick={workspace}>
                  Antworten bewerten <ArrowRight />
                </button>
              </>
            ) : (
              <p className="muted">{c.process?.waiting_for}</p>
            )}
            {status}
          </aside>
        </div>
      )}
    </>
  );
}

function Request({ c }: { c: Staff }) {
  const i = c.intake_input;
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
          {f.proposed_scope && <p className="prose muted">{f.proposed_scope}</p>}
        </div>
      ))}
      {!!i?.requested_goals?.length && (
        <div className="block">
          <span className="lbl">Gewünschte Prüfleistung</span>
          <p className="prose">{i.requested_goals.join(", ")}</p>
        </div>
      )}
      {(i?.customer_objective || c.order_message) && (
        <div className="block">
          <span className="lbl">Anmerkungen</span>
          <p className="prose">{i?.customer_objective || c.order_message}</p>
        </div>
      )}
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
  c,
  busy,
  status,
  cancel,
  submit,
}: {
  c: Staff;
  busy: boolean;
  status: React.ReactNode;
  cancel?: () => void;
  submit: (f: { scope: string; exclusions: string; deadline: string; message: string }) => void;
}) {
  const [scope, setScope] = useState(
    c.scope || c.intake_input?.customer_scope || "",
  );
  const [exclusions, setExclusions] = useState(c.exclusions || "");
  const [deadline, setDeadline] = useState(inDays(30));
  const [note, setNote] = useState("");
  return (
    <div className="columns">
      <Request c={c} />
      <aside className="card sheet side">
        <h2>Prüfumfang festlegen</h2>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            submit({ scope: scope.trim(), exclusions: exclusions.trim(), deadline, message: note.trim() });
          }}
        >
          <label>
            Prüfumfang
            <textarea
              rows={7}
              required
              minLength={10}
              maxLength={4000}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              placeholder="Was genau wird geprüft? Standorte, Systeme, Prozesse."
            />
          </label>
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
          <label>
            Nachricht an den Kunden (optional)
            <textarea
              rows={3}
              maxLength={1500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <button className="btn p big" disabled={busy || scope.trim().length < 10}>
            <Send /> Angebot senden
          </button>
          {cancel && (
            <button type="button" className="btn" disabled={busy} onClick={cancel}>
              Abbrechen
            </button>
          )}
          <p className="lbl note">
            Nimmt der Kunde an, sieht er sofort die Fragen zu diesem Umfang.
          </p>
        </form>
        {status}
      </aside>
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
      const prepared = await api<Anchor>(endpoint("/release/" + c.id), "POST", {});
      setAnchor(prepared.report);
      if (prepared.report?.state === "open")
        await signAndSend(
          wallet,
          (address) => api(endpoint("/release/" + c.id + "/plan"), "POST", { address }),
          (hash, witness) =>
            api(endpoint("/release/" + c.id + "/witness"), "POST", { hash, witness }),
        );
      await api(endpoint("/release/" + c.id + "/deliver"), "POST", {});
      await read();
      await reload();
    }, "Bericht freigegeben. Der Kunde kann ihn jetzt herunterladen.");
  return (
    <div className="columns">
      <section className="card sheet stage">
        <div className="sech">
          <h2>Prüfbericht</h2>
          {report && <span className="lbl mono">{report.id}</span>}
        </div>
        {report ? (
          <div className="findings">
            {Object.entries(report.reviews ?? {}).map(([id, f]) => (
              <div className="finding" key={id}>
                <div className="split">
                  <span className="lbl mono">{id}</span>
                  <span className="chip mute">{f.fulfillment}</span>
                </div>
                <h3>{report.criteria_snapshot?.find((q) => q.id === id)?.title || id}</h3>
                {f.finding && <p className="prose">{f.finding}</p>}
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
              <a className="lbl mono" href={explorer(anchor.hash)} target="_blank" rel="noreferrer">
                {anchor.state === "anchored" ? "Auf Cardano verankert" : "Verankerung läuft"} ·{" "}
                {short(anchor.hash)}
              </a>
            )}
          </div>
        )}
        {!(delivered && anchor?.hash) && (
          <>
            <p className="muted">
              Die Freigabe erzeugt die PDF. Sie signieren den Fingerprint mit
              Ihrer Wallet, dann geht der Bericht an den Kunden.
            </p>
            {anchor?.state !== "pending" && anchor?.state !== "anchored" && (
              <WalletPick value={wallet} pick={pick} />
            )}
            <button
              className="btn p big"
              disabled={busy || (anchor?.state !== "pending" && anchor?.state !== "anchored" && !wallets().length)}
              onClick={() => void release()}
            >
              <Check /> Bericht freigeben
            </button>
          </>
        )}
        {status}
      </aside>
    </div>
  );
}
