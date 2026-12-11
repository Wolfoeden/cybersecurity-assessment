import React, { useEffect, useState } from "react";
import { ArrowRight, UserRoundPlus } from "lucide-react";
import { api, message } from "./api";
import type { CaseResult } from "./caseTypes";
import { personName } from "./CustomerCase";

export const assessorTabs = [
  "Übersicht",
  "Fragen",
  "Nachweise",
  "Bewertung",
  "Bericht",
  "Prüfspur",
] as const;
export type AssessorTab = (typeof assessorTabs)[number];
const auditLabels: Record<string, string> = {
  "process.case_claimed": "Fall übernommen",
  "process.team_assigned": "Senior zugeordnet",
  "process.junior_added": "Junior hinzugefügt",
  "process.team_reassigned": "Team geändert",
  "scope.sent_for_customer_review": "Angebot gesendet",
  "scope.customer_confirmed": "Angebot angenommen",
  "tasks.selection_published": "Fragen freigegeben",
  "task.drafted": "Antwort gespeichert",
  "task.submitted": "Antwort eingereicht",
  "process.draft_sent": "Bericht zur Faktenprüfung gesendet",
  "process.senior_approved": "Bericht freigegeben",
};
type Endpoint = (path: string) => string;
type Person = { name: string; email: string };
type AuditItem = { id: string; at: string; action: string; details?: string };

export function AssessorDetails({
  tab,
  result,
  endpoint,
  workspace,
}: {
  tab: AssessorTab;
  result: CaseResult;
  endpoint: Endpoint;
  workspace: () => void;
}) {
  const c = result.case;
  if (tab === "Prüfspur") return <Audit id={c.id} endpoint={endpoint} />;
  if (tab === "Fragen") {
    const tasks = (c.tasks ?? []).filter((task) => task.status !== "Entwurf");
    return (
      <section className="card sheet assessor-detail">
        <h2>Freigegebene Fragen</h2>
        {!tasks.length && (
          <p>
            Der Kunde sieht die Fragen, sobald er das Angebot angenommen hat.
          </p>
        )}
        {tasks.map((task) => {
          const criterion = c.criteria?.find(
            (item) => item.id === task.criterion_id,
          );
          return (
            <details key={task.id}>
              <summary>
                {criterion?.title || task.criterion_id}
                <span className="chip mute">{task.status}</span>
              </summary>
              {(criterion?.subquestions ?? []).map((q) => {
                const answer = task.sub_answers?.[q.id];
                return (
                  <div key={q.id} className="block">
                    <strong>{q.question}</strong>
                    {q.norm_element && (
                      <span className="lbl">{q.norm_element}</span>
                    )}
                    {answer?.answer && (
                      <p>
                        {answer.answer}
                        {answer.note ? " · " + answer.note : ""}
                      </p>
                    )}
                  </div>
                );
              })}
            </details>
          );
        })}
      </section>
    );
  }
  if (tab === "Nachweise")
    return (
      <section className="card sheet assessor-detail">
        <h2>Nachweise</h2>
        {!c.evidence?.length && (
          <p>Für diesen Fall wurden noch keine Nachweise angefügt.</p>
        )}
        {c.evidence?.map((file) => (
          <div className="assessor-meta-row" key={file.id}>
            <strong>{file.name}</strong>
            <span>{file.status}</span>
          </div>
        ))}
        {c.evidence?.length ? (
          <button className="btn q" onClick={workspace}>
            Originale und Nachweisprüfung <ArrowRight size={16} />
          </button>
        ) : null}
      </section>
    );
  return (
    <section className="card sheet assessor-detail">
      <h2>
        {tab === "Bericht" ? "Berichtsentwurf" : "Bewertungen bearbeiten"}
      </h2>
      <p>
        {tab === "Bericht"
          ? "Feststellungen und Berichtsentwurf werden in der fachlichen Prüfung bearbeitet. Die Berichtfreigabe erscheint hier, sobald der Entwurf dafür bereit ist."
          : "Bewerten Sie Nachweise und Kundenantworten und öffnen Sie bei Bedarf Serafin mit den Fundstellen."}
      </p>
      <button className="btn p" onClick={workspace}>
        Fachliche Prüfung öffnen <ArrowRight size={16} />
      </button>
    </section>
  );
}

function Audit({ id, endpoint }: { id: string; endpoint: Endpoint }) {
  const [events, setEvents] = useState<AuditItem[] | null>(null),
    [error, fail] = useState("");
  const url = endpoint("/cases/" + id + "/audit");
  useEffect(() => {
    let active = true;
    api<{ events: AuditItem[] }>(url)
      .then((r) => {
        if (active) setEvents(r.events);
      })
      .catch((e) => {
        if (active) fail(message(e));
      });
    return () => {
      active = false;
    };
  }, [url]);
  return (
    <section className="card sheet assessor-detail">
      <h2>Prüfspur</h2>
      {error ? (
        <p role="alert">{error}</p>
      ) : !events ? (
        <p role="status">Prüfspur wird geladen …</p>
      ) : !events.length ? (
        <p>Es gibt noch keine Einträge.</p>
      ) : (
        <ol className="assessor-audit">
          {[...events].reverse().map((e) => (
            <li key={e.id}>
              <time dateTime={e.at}>
                {new Date(e.at).toLocaleString("de-DE", {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              </time>
              <div>
                <strong>{auditLabels[e.action] || e.action}</strong>
                {e.details && <p>{e.details}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function AssessorTeam({
  result,
  endpoint,
  setResult,
}: {
  result: CaseResult;
  endpoint: Endpoint;
  setResult: (result: CaseResult) => void;
}) {
  const c = result.case;
  const admin = result.viewer.case_role === "team";
  const senior =
    personName(c.process?.team?.senior) || c.team_assignment?.senior;
  const junior =
    personName(c.process?.team?.junior) || c.team_assignment?.junior;
  const [editing, edit] = useState(false),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const [candidates, setCandidates] = useState<Person[]>([]),
    [staff, setStaff] = useState<{ senior: string[]; junior: string[] }>();
  const [seniorChoice, setSenior] = useState(""),
    [juniorChoice, setJunior] = useState("");
  const adjustable = !["abgeschlossen", "gestoppt"].includes(
    c.process?.step ?? "",
  );
  const canEdit =
    adjustable && (admin || (result.viewer.case_role === "senior" && !junior));
  async function begin() {
    lock(true);
    fail("");
    try {
      if (admin) {
        setStaff(
          await api<{ senior: string[]; junior: string[] }>(
            endpoint("/tenant/team-options"),
          ),
        );
        setSenior(c.team_assignment?.senior ?? "");
        setJunior(c.team_assignment?.junior ?? "");
      } else {
        const people = await api<Person[]>(
          endpoint("/cases/" + c.id + "/junior-directory"),
        );
        setCandidates(people);
      }
      edit(true);
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  async function save() {
    const action = admin
      ? senior
        ? "reassign-team"
        : "assign-team"
      : "add-junior";
    lock(true);
    fail("");
    try {
      const updated = await api<CaseResult>(
        endpoint("/cases/" + c.id + "/process/" + action),
        "POST",
        {
          expected_revision: c.revision,
          senior: seniorChoice,
          junior: juniorChoice,
        },
      );
      setResult(updated);
      edit(false);
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  return (
    <section className="card sheet assessor-team">
      <div className="split">
        <h2>Prüfteam</h2>
        {canEdit && !editing && (
          <button
            className="btn q"
            disabled={busy}
            onClick={() => void begin()}
          >
            <UserRoundPlus size={16} />{" "}
            {admin ? "Team zuordnen" : "Junior hinzufügen"}
          </button>
        )}
      </div>
      <div className="assessor-meta-row">
        <span>Senior</span>
        <strong>{senior || "Noch nicht zugeordnet"}</strong>
      </div>
      {junior && (
        <div className="assessor-meta-row">
          <span>Junior</span>
          <strong>{junior}</strong>
        </div>
      )}
      {editing && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {admin && (
            <label>
              Senior Assessor
              <select
                required
                value={seniorChoice}
                onChange={(e) => setSenior(e.target.value)}
              >
                <option value="">Bitte auswählen</option>
                {staff?.senior.map((email) => (
                  <option key={email}>{email}</option>
                ))}
              </select>
            </label>
          )}
          {(!admin || senior) && (
            <label>
              {admin ? "Junior (optional)" : "Name oder E-Mail suchen"}
              {admin ? (
                <select
                  value={juniorChoice}
                  onChange={(e) => setJunior(e.target.value)}
                >
                  <option value="">Kein Junior</option>
                  {staff?.junior.map((email) => (
                    <option key={email}>{email}</option>
                  ))}
                </select>
              ) : (
                <>
                  <input
                    list="junior-consultants"
                    required
                    value={juniorChoice}
                    onChange={(e) => setJunior(e.target.value)}
                  />
                  <datalist id="junior-consultants">
                    {candidates.map((p) => (
                      <option key={p.email} value={p.email}>
                        {p.name}
                      </option>
                    ))}
                  </datalist>
                </>
              )}
            </label>
          )}
          {!admin && !candidates.length && (
            <p>Für diesen Fall ist derzeit kein Junior verfügbar.</p>
          )}
          <div className="pillrow">
            <button
              className="btn p"
              disabled={
                busy ||
                (admin
                  ? !seniorChoice
                  : !candidates.some((p) => p.email === juniorChoice))
              }
            >
              {admin ? "Zuordnung speichern" : "Hinzufügen"}
            </button>
            <button type="button" className="btn q" onClick={() => edit(false)}>
              Abbrechen
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
