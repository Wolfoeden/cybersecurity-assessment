import React, { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, UserRound } from "lucide-react";
import { api, message } from "./api";

type Membership = {
  tenant_id: string;
  role: "admin" | "senior_assessor" | "consultant" | "customer";
};
type Summary = {
  id: string;
  client?: string;
  product?: string;
  service_label?: string;
  step_label: string;
  role_label: string;
  next_action?: { label: string };
  waiting_for?: string;
};
type Answer = { answer: string; note: string };
type Task = {
  id: string;
  criterion_id: string;
  status: string;
  sub_answers?: Record<string, Answer>;
};
type Question = {
  id: string;
  question: string;
  norm_element?: string;
  proof?: string;
};
type Criterion = { id: string; title: string; subquestions?: Question[] };
type CaseResult = {
  case: {
    id: string;
    name?: string;
    client?: string;
    scope?: string;
    objective?: string;
    exclusions?: string;
    revision: number;
    scope_review_status?: string;
    pilot_ack?: Record<string, unknown>;
    tasks?: Task[];
    criteria?: Criterion[];
    process?: {
      label?: string;
      waiting_for?: string;
      step?: string;
      team?: { senior?: { name: string } };
    };
  };
  viewer: { id: string; case_role: string };
};
const choices = ["Ja", "Teilweise", "Nein", "Unbekannt", "Nicht anwendbar"];
const labels = {
  admin: "Administration",
  senior_assessor: "Senior Assessor",
  consultant: "Consultant",
  customer: "Kunde",
};
const selectedCase = () => {
  const id = new URLSearchParams(location.search).get("fall");
  return id && /^3PA-\d{4}-\d{3,6}$/.test(id) ? id : "";
};

export function ExistingCases() {
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [tenant, setTenant] = useState(""),
    [role, setRole] = useState("");
  const [selected, select] = useState(selectedCase),
    [result, open] = useState<CaseResult | null>(null);
  const [rows, list] = useState<Summary[]>([]),
    [queue, inbox] = useState<{ id: string }[]>([]);
  const [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [ready, markReady] = useState(false);
  const [notice, inform] = useState("");
  const ownRoles = memberships.filter((m) => m.tenant_id === tenant);
  const admin = ownRoles.some((m) => m.role === "admin");
  const senior = role
    ? role === "senior_assessor"
    : !admin && ownRoles.some((m) => m.role === "senior_assessor");
  const params = new URLSearchParams();
  if (tenant) params.set("tenant_id", tenant);
  if (role && admin) params.set("role", role);
  const endpoint = (p: string) =>
    "/api/assessment" + p + "?" + params.toString();

  useEffect(() => {
    let active = true;
    api<Membership[]>("/api/assessment/memberships")
      .then((data) => {
        if (!active) return;
        setMemberships(data);
        const tenants = [...new Set(data.map((m) => m.tenant_id))];
        if (tenants.length === 1) setTenant(tenants[0]);
      })
      .catch((e) => {
        if (active) fail(message(e));
      })
      .finally(() => {
        if (active) markReady(true);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!tenant) return;
    let active = true;
    fail("");
    list([]);
    inbox([]);
    open(null);
    const read = async () => {
      if (selected) {
        const data = await api<CaseResult>(endpoint("/cases/" + selected));
        if (active) open(data);
      } else {
        const data = await api<Summary[]>(endpoint("/cases"));
        if (active) list(data);
        if (senior) {
          const pending = await api<{ id: string }[]>(
            endpoint("/intake-queue"),
          );
          if (active) inbox(pending);
        }
      }
    };
    void read().catch((e) => {
      if (active) fail(message(e));
    });
    return () => {
      active = false;
    };
  }, [tenant, role, selected, senior]);
  function go(id: string) {
    inform("");
    history.replaceState(
      null,
      "",
      id ? "?fall=" + encodeURIComponent(id) : "/",
    );
    select(id);
  }
  async function act(work: () => Promise<void>) {
    lock(true);
    fail("");
    try {
      await work();
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  async function workspace() {
    await act(async () => {
      const data = await api<{ url: string }>(
        "/api/assessment/workspace",
        "POST",
        selected ? { id: selected } : {},
      );
      location.assign(data.url);
    });
  }
  async function update(suffix: string, body: Record<string, unknown> = {}) {
    if (!result) return;
    const value = await api<CaseResult>(
      endpoint("/cases/" + result.case.id + suffix),
      "POST",
      { ...body, expected_revision: result.case.revision },
    );
    open(value);
  }
  const customer =
    ownRoles.some((m) => m.role === "customer") &&
    (!admin || role === "customer");
  const activeCase = result?.case;
  return (
    <>
      <div className="progressline">
        <span>{selected ? "Auftrag · " + selected : "Meine Prüfaufträge"}</span>
        {tenant && (
          <button
            className="btn q"
            disabled={busy}
            onClick={() => void workspace()}
          >
            Prüfarbeitsplatz öffnen <ArrowRight size={16} />
          </button>
        )}
      </div>
      {ready && memberships.length > 0 && (
        <div className="assessment-select">
          {new Set(memberships.map((m) => m.tenant_id)).size > 1 && (
            <label>
              Arbeitsbereich
              <select
                value={tenant}
                onChange={(e) => {
                  setTenant(e.target.value);
                  setRole("");
                }}
              >
                <option value="">Bitte auswählen</option>
                {[...new Set(memberships.map((m) => m.tenant_id))].map((id) => (
                  <option key={id} value={id}>
                    {id === "tenant_demo_pilot" ? "XPORTAL" : id}
                  </option>
                ))}
              </select>
            </label>
          )}
          {admin && ownRoles.length > 1 && (
            <label>
              Rolle
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">Administration</option>
                {ownRoles
                  .filter((m) => m.role !== "admin")
                  .map((m) => (
                    <option key={m.role} value={m.role}>
                      {labels[m.role]}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {selected && (
        <button className="btn q" onClick={() => go("")}>
          <ArrowLeft size={16} /> Alle Fälle
        </button>
      )}
      {tenant && !selected && (
        <section className="card sheet">
          <h1>Ihre Prüfaufträge</h1>
          {rows.length === 0 && (
            <p>Für diese Ansicht sind keine Aufträge vorhanden.</p>
          )}
          <ul className="case-list">
            {rows.map((c) => (
              <li key={c.id}>
                <button className="btn" onClick={() => go(c.id)}>
                  {c.id} ·{" "}
                  {c.client || c.product || c.service_label || "Prüfauftrag"}{" "}
                  <ArrowRight size={16} />
                </button>
                <span>
                  {c.step_label} · {c.role_label}
                </span>
                <small>{c.next_action?.label || c.waiting_for}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {senior && !selected && queue.length > 0 && (
        <section className="card sheet">
          <h2>Offene Anfragen</h2>
          {queue.map((c) => (
            <div className="progressline" key={c.id}>
              <span>{c.id}</span>
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await api(
                      endpoint("/cases/" + c.id + "/claim"),
                      "POST",
                      {},
                    );
                    go(c.id);
                  })
                }
              >
                Fall übernehmen
              </button>
            </div>
          ))}
        </section>
      )}
      {tenant && !selected && customer && (
        <details className="card sheet">
          <summary>Neuen Prüfauftrag anfragen</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void act(async () => {
                const data = await api<{ id: string }>(
                  endpoint("/cases"),
                  "POST",
                  {
                    client: f.get("company"),
                    intake: {
                      version: 3,
                      goals: [f.get("goal")],
                      objective_note: f.get("note"),
                    },
                  },
                );
                go(data.id);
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
              <textarea name="note" maxLength={600} />
            </label>
            <button className="btn p" disabled={busy}>
              Prüfauftrag anfragen
            </button>
          </form>
        </details>
      )}
      {activeCase && result && (
        <>
          <section className="card sheet">
            <span className="eyebrow">{activeCase.process?.label}</span>
            <h1>{activeCase.client || activeCase.name || "Ihr Prüfauftrag"}</h1>
            {activeCase.process?.waiting_for && (
              <p>{activeCase.process.waiting_for}</p>
            )}
            {activeCase.scope && (
              <>
                <h2>Prüfumfang</h2>
                <p>{activeCase.scope}</p>
              </>
            )}
            {activeCase.exclusions && (
              <p>Ausgeschlossen: {activeCase.exclusions}</p>
            )}
            {activeCase.process?.team?.senior && (
              <p>
                <UserRound size={15} /> {activeCase.process.team.senior.name}
              </p>
            )}
            {result.viewer.case_role === "customer" &&
              activeCase.scope_review_status === "zur_kundenpruefung" && (
                <button
                  className="btn p"
                  disabled={busy}
                  onClick={() =>
                    void act(() => update("/scope/confirm-customer"))
                  }
                >
                  Prüfumfang bestätigen
                </button>
              )}
          </section>
          {result.viewer.case_role === "customer" &&
          activeCase.tasks?.length &&
          activeCase.pilot_ack?.[result.viewer.id] ? (
            <ExistingQuestions
              result={result}
              busy={busy}
              submit={(path, data, next) =>
                void act(async () => {
                  await update(path, data);
                  inform(
                    path.endsWith("/draft")
                      ? "Zwischenstand gespeichert."
                      : "Antworten eingereicht.",
                  );
                  next?.();
                })
              }
            />
          ) : null}
          {result.viewer.case_role === "customer" &&
            Boolean(activeCase.tasks?.length) &&
            !activeCase.pilot_ack?.[result.viewer.id] && (
              <section className="card sheet">
                <h2>Hinweise zur Pilotphase</h2>
                <p>
                  Ihre Angaben und Nachweise werden verschlüsselt gespeichert.
                  Die fachliche Freigabe erteilt der zuständige Senior. Die
                  Kenntnisnahme wird in der Prüfspur protokolliert.
                </p>
                <button
                  className="btn p"
                  disabled={busy}
                  onClick={() => void act(() => update("/pilot/ack"))}
                >
                  Verstanden
                </button>
              </section>
            )}
        </>
      )}
    </>
  );
}

function ExistingQuestions({
  result,
  busy,
  submit,
}: {
  result: CaseResult;
  busy: boolean;
  submit: (
    path: string,
    data: Record<string, unknown>,
    next?: () => void,
  ) => void;
}) {
  const c = result.case;
  const [index, pos] = useState(0);
  const tasks = c.tasks ?? [];
  const task = tasks[Math.min(index, tasks.length - 1)];
  const criterion = c.criteria?.find((item) => item.id === task?.criterion_id);
  const [draft, setDraft] = useState<Record<string, Answer>>(
    task?.sub_answers ?? {},
  );
  useEffect(() => {
    setDraft(task?.sub_answers ?? {});
  }, [task?.id, c.revision]);
  if (!task || !criterion) return null;
  const editable = [
    "veröffentlicht",
    "in Bearbeitung",
    "erneute Rückfrage",
  ].includes(task.status);
  function move(next: number) {
    if (
      editable &&
      JSON.stringify(draft) !== JSON.stringify(task.sub_answers ?? {})
    )
      submit("/tasks/" + task.id + "/draft", { answers: draft }, () =>
        pos(next),
      );
    else pos(next);
  }
  const change = (id: string, v: Partial<Answer>) =>
    setDraft({ ...draft, [id]: { ...(draft[id] ?? { answer: "", note: "" }), ...v } });
  return (
    <section className="card sheet">
      <div className="progressline">
        <span>
          Fragegruppe {index + 1} von {tasks.length}
        </span>
        <span>{task.status}</span>
      </div>
      <h2>{criterion.title}</h2>
      {(criterion.subquestions ?? []).map((q) => (
        <fieldset
          key={q.id}
          disabled={!editable || busy}
          className="assessment-question"
        >
          <legend>{q.question}</legend>
          <small>
            {q.id}
            {q.norm_element ? " · " + q.norm_element : ""}
          </small>
          <label>
            Antwort
            <select
              value={draft[q.id]?.answer ?? ""}
              onChange={(e) => change(q.id, { answer: e.target.value })}
            >
              <option value="">Bitte auswählen</option>
              {choices.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
          <label>
            Erläuterung
            <textarea
              maxLength={1600}
              value={draft[q.id]?.note ?? ""}
              onChange={(e) => change(q.id, { note: e.target.value })}
            />
          </label>
        </fieldset>
      ))}
      <div className="assessment-select">
        <button
          className="btn"
          disabled={busy || index === 0}
          onClick={() => move(index - 1)}
        >
          Zurück
        </button>
        {editable && (
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                submit("/tasks/" + task.id + "/draft", { answers: draft })
              }
            >
              Zwischenstand speichern
            </button>
            <button
              className="btn p"
              disabled={busy}
              onClick={() =>
                submit("/tasks/" + task.id + "/submit", { answers: draft })
              }
            >
              Antworten einreichen <Check size={16} />
            </button>
          </>
        )}
        <button
          className="btn"
          disabled={busy || index >= tasks.length - 1}
          onClick={() => move(index + 1)}
        >
          Weiter
        </button>
      </div>
    </section>
  );
}
