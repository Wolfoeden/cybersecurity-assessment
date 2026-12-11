import React, { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, UserRound } from "lucide-react";
import { Questionnaire } from "./Questionnaire";
import type { CaseView } from "../shared/model";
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
    evidence?: { id: string; name: string; question_ids?: string[] }[];
    assessment_reference?: string;
    customer_input_editable?: boolean;
    customer_scope_input?: { fields: Record<string, string> };
    draft?: {
      findings?: {
        criterion_id: string;
        title: string;
        finding: string;
        rationale: string;
      }[];
    };
    work_items?: {
      id: string;
      criterion_id: string;
      question_id?: string;
      title: string;
      description: string;
      due_date?: string;
      status: string;
      needs_review?: boolean;
      assessor_reply?: string;
      expected_evidence?: string;
    }[];
    measures_access?: { enabled: boolean; reason?: string };
    reports?: {
      id: string;
      scope: string;
      assessor: string;
      senior_approved_at: string;
      warning?: string;
      criteria_snapshot?: { id: string; title: string }[];
      reviews?: Record<
        string,
        { fulfillment: string; finding: string; rationale: string }
      >;
      open_criteria?: string[];
    }[];
    assessment_profile?: unknown;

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
  const [questionnaire, showQuestions] = useState(false);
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
    showQuestions(false);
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
        endpoint("/workspace"),
        "POST",
        selected ? { id: selected } : {},
      );
      location.assign(data.url);
    });
  }
  async function update(
    suffix: string,
    body: Record<string, unknown> | FormData = {},
  ) {
    if (!result) return;
    const payload = withRevision(body, result.case.revision);
    const value = await api<CaseResult>(
      endpoint("/cases/" + result.case.id + suffix),
      "POST",
      payload,
    );
    open(value);
  }
  const customer =
    ownRoles.some((m) => m.role === "customer") &&
    (!admin || role === "customer");
  const activeCase = result?.case;
  const customerCase = result?.viewer.case_role === "customer";
  const canOpenWorkspace =
    !!tenant &&
    role !== "customer" &&
    ownRoles.some((m) => m.role !== "customer") &&
    (!selected || (!!result && !customerCase));
  const ownTasks = (activeCase?.tasks ?? []).filter(editableTask);
  const questionsReady = customerCase && ownTasks.length > 0;
  if (questionnaire && result && customerCase) {
    return (
      <CustomerQuestionnaire
        key={result.case.id}
        result={result}
        endpoint={endpoint}
        update={open}
        exit={() => showQuestions(false)}
        complete={() => {
          showQuestions(false);
          inform("Antworten eingereicht.");
        }}
      />
    );
  }
  return (
    <>
      <div className="progressline">
        <span>{selected ? "Auftrag · " + selected : "Meine Prüfaufträge"}</span>
        {canOpenWorkspace && (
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
          <h1>{customer ? "Ihre Aufträge" : "Prüffälle"}</h1>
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
                  {c.step_label}
                  {!customer && " · " + c.role_label}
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
          {questionsReady && activeCase.pilot_ack?.[result.viewer.id] && (
            <section className="card sheet">
              <h2>Fragebogen</h2>
              <p>{ownTasks.length} offene Themen.</p>
              <button className="btn p" onClick={() => showQuestions(true)}>
                {ownTasks.some((task) =>
                  Object.values(task.sub_answers ?? {}).some(
                    (answer) => answer.answer,
                  ),
                )
                  ? "Fragebogen fortsetzen"
                  : "Fragen beantworten"}{" "}
                <ArrowRight size={16} />
              </button>
            </section>
          )}
          {customerCase && (
            <CustomerActions
              data={result}
              busy={busy}
              submit={(path, data) =>
                void act(async () => {
                  await update(path, data);
                  inform("Gespeichert.");
                })
              }
            />
          )}
          {result.viewer.case_role === "customer" &&
            (questionsReady ||
              activeCase.customer_input_editable ||
              Boolean(activeCase.work_items?.length)) &&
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
                  onClick={() =>
                    void act(async () => {
                      await update("/pilot/ack");
                      if (questionsReady) showQuestions(true);
                    })
                  }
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

function editableTask(task: Task) {
  return ["veröffentlicht", "in Bearbeitung", "erneute Rückfrage"].includes(
    task.status,
  );
}

function CustomerQuestionnaire({
  result,
  endpoint,
  update,
  complete,
  exit,
}: {
  result: CaseResult;
  endpoint: (path: string) => string;
  update: (v: CaseResult) => void;
  complete: () => void;
  exit: () => void;
}) {
  // Keep the question order for this visit. A submission can close one task at a time.
  const [tasks] = useState(
    () =>
      new Set(
        (result.case.tasks ?? []).filter(editableTask).map((task) => task.id),
      ),
  );
  const current = React.useRef(result);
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
      senior: c.process?.team?.senior?.name || "Ihr Prüfteam",
      profile: {
        version: c.assessment_reference || "Prüffragen",
        scope: c.scope || "Freigegebener Prüfumfang",
        questions: items.map(({ question, criterion }) => ({
          id: question.id,
          title: question.question,
          topic: criterion.title,
          source: question.norm_element || "",
          example: question.proof || "",
          points: [],
          guidance: "",
        })),
      },
      answers: Object.fromEntries(
        items.flatMap(({ question, task }) => {
          const answer = task.sub_answers?.[question.id];
          const attachment = c.evidence?.findLast((item) =>
            item.question_ids?.includes(question.id),
          );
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
  async function mutate(
    path: string,
    data: Record<string, unknown> | FormData,
  ) {
    const c = current.current.case;
    const payload = withRevision(data, c.revision);
    const next = await api<CaseResult>(
      endpoint("/cases/" + c.id + path),
      "POST",
      payload,
    );
    current.current = next;
    update(next);
    return form(next);
  }
  function item(id: string) {
    const entry = questionInfo(current.current).find(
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
    return <p>Derzeit sind keine Fragen zur Bearbeitung veröffentlicht.</p>;
  return (
    <Questionnaire
      c={c}
      onExit={exit}
      update={() => {}}
      persistence={{
        choices,
        save: (_current, id, value) => {
          const { task } = item(id);
          return mutate("/tasks/" + task.id + "/draft", {
            answers: { [id]: { answer: value.choice, note: value.note } },
          });
        },
        submit: async () => {
          for (const task of current.current.case.tasks ?? []) {
            if (tasks.has(task.id) && editableTask(task))
              await mutate("/tasks/" + task.id + "/submit", {});
          }
          complete();
          return form(current.current);
        },
        attach: (_current, id, file) => {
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
          return mutate("/evidence", body);
        },
      }}
    />
  );
}
function withRevision(
  body: Record<string, unknown> | FormData,
  revision: number,
) {
  if (!(body instanceof FormData))
    return { ...body, expected_revision: revision };
  body.set("expected_revision", String(revision));
  return body;
}
function CustomerActions({
  data,
  busy,
  submit,
}: {
  data: CaseResult;
  busy: boolean;
  submit: (path: string, data: Record<string, unknown> | FormData) => void;
}) {
  const c = data.case;
  const acknowledged = Boolean(c.pilot_ack?.[data.viewer.id]);
  const report = c.reports?.at(-1);
  function values(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    return Object.fromEntries(new FormData(e.currentTarget).entries());
  }
  return (
    <>
      {c.process?.step === "beteiligte" && (
        <section className="card sheet">
          <h2>Ansprechperson benennen</h2>
          <form
            onSubmit={(e) =>
              submit("/process/name-participants", {
                contact_format: "split",
                participants: [values(e)],
              })
            }
          >
            <label>
              Name
              <input name="name" required maxLength={120} />
            </label>
            <label>
              Aufgabe im Unternehmen
              <input name="role" required maxLength={120} />
            </label>
            <label>
              E-Mail
              <input name="email" type="email" required maxLength={160} />
            </label>
            <label>
              Telefonnummer
              <input
                name="phone"
                type="tel"
                required
                minLength={5}
                maxLength={40}
              />
            </label>
            <button className="btn p" disabled={busy}>
              Ansprechperson bestätigen
            </button>
          </form>
        </section>
      )}
      {acknowledged && c.customer_input_editable && (
        <section className="card sheet">
          <h2>Angaben zum Auftrag</h2>
          <form
            onSubmit={(e) =>
              submit("/scope/customer-input", { fields: values(e) })
            }
          >
            <label>
              Unternehmen
              <input
                name="client"
                defaultValue={c.customer_scope_input?.fields.client}
                maxLength={160}
              />
            </label>
            <label>
              Was soll die Prüfung klären?
              <textarea
                name="objective"
                defaultValue={c.customer_scope_input?.fields.objective}
                maxLength={4000}
              />
            </label>
            <label>
              Beschreibung des Unternehmens
              <textarea
                name="company_description"
                defaultValue={
                  c.customer_scope_input?.fields.company_description
                }
                maxLength={4000}
              />
            </label>
            <button className="btn p" disabled={busy}>
              Angaben speichern
            </button>
          </form>
        </section>
      )}
      {c.scope_review_status === "zur_kundenpruefung" && (
        <details className="card sheet">
          <summary>Änderung zum Prüfumfang anfragen</summary>
          <form onSubmit={(e) => submit("/scope/request-change", values(e))}>
            <label>
              Was soll angepasst werden?
              <textarea
                name="message"
                required
                minLength={10}
                maxLength={2000}
              />
            </label>
            <button className="btn" disabled={busy}>
              Änderungswunsch senden
            </button>
          </form>
        </details>
      )}
      {c.draft && c.process?.step === "faktenpruefung" && (
        <section className="card sheet">
          <h2>Feststellungen auf sachliche Richtigkeit prüfen</h2>
          {(c.draft.findings ?? []).map((f) => (
            <div key={f.criterion_id}>
              <h3>{f.title}</h3>
              <p>{f.finding || f.rationale}</p>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              const fields = values(e);
              submit("/process/fact-feedback", {
                ...fields,
                confirmed: !String(fields.message).trim(),
              });
            }}
          >
            <label>
              Sachliche Korrekturen
              <textarea name="message" maxLength={4000} />
            </label>
            <button className="btn p" disabled={busy}>
              Faktenprüfung abschließen
            </button>
          </form>
        </section>
      )}
      {acknowledged &&
        (c.work_items ?? []).map((w) => (
          <section className="card sheet" key={w.id}>
            <h2>{w.title}</h2>
            <p>{w.description}</p>
            {w.expected_evidence && (
              <p>Benötigter Nachweis: {w.expected_evidence}</p>
            )}
            {w.assessor_reply && <p>{w.assessor_reply}</p>}
            <p>
              {w.status}
              {w.due_date ? " · Frist " + w.due_date : ""}
            </p>
            {!w.needs_review &&
              ["Offen", "In Bearbeitung", "Nacharbeit"].includes(w.status) && (
                <>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const body = new FormData(e.currentTarget);
                      body.set("work_item_id", w.id);
                      body.set("criterion_ids", w.criterion_id);
                      if (w.question_id) body.set("question_id", w.question_id);
                      submit("/evidence", body);
                    }}
                  >
                    <label>
                      Nachweis anfügen
                      <input
                        type="file"
                        name="file"
                        required
                        accept=".pdf,.docx,.txt"
                      />
                    </label>
                    <button className="btn" disabled={busy}>
                      Nachweis speichern
                    </button>
                  </form>
                  <form
                    onSubmit={(e) =>
                      submit("/work-items/" + w.id + "/submit", {
                        data: values(e),
                      })
                    }
                  >
                    <label>
                      Antwort an das Prüfteam
                      <textarea
                        name="note"
                        minLength={2}
                        maxLength={2500}
                        required
                      />
                    </label>
                    <button className="btn p" disabled={busy}>
                      Antwort einreichen
                    </button>
                  </form>
                </>
              )}
          </section>
        ))}
      {report && (
        <section className="card sheet customer-report">
          <span className="eyebrow">{report.id} · Freigegeben</span>
          <h2>Ihr Prüfbericht</h2>
          <p>
            {report.assessor} ·{" "}
            {new Date(report.senior_approved_at).toLocaleDateString("de-DE")}
          </p>
          <h3>Prüfumfang</h3>
          <p>{report.scope}</p>
          {Object.entries(report.reviews ?? {}).map(([id, f]) => (
            <div key={id}>
              <h3>
                {report.criteria_snapshot?.find((q) => q.id === id)?.title ||
                  id}
              </h3>
              <p>{f.fulfillment}</p>
              <p>{f.finding}</p>
              <p>{f.rationale}</p>
            </div>
          ))}
          {report.open_criteria?.length ? (
            <p>Offene Kriterien: {report.open_criteria.join(", ")}</p>
          ) : null}
          {report.warning && <p>{report.warning}</p>}
          <button className="btn" onClick={() => window.print()}>
            Bericht drucken oder als PDF speichern
          </button>
          {c.process?.step === "bericht_uebermittelt" &&
            Boolean(c.assessment_profile) && (
              <button
                className="btn p"
                disabled={busy}
                onClick={() => submit("/process/customer-decision", {})}
              >
                Bericht zur Kenntnis nehmen
              </button>
            )}
        </section>
      )}
    </>
  );
}
