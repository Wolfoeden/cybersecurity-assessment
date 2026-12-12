import { catalog } from "./catalog";
import { caseText } from "./caseText";
import { t } from "./locale";
import React, { useEffect, useState } from "react";
import { ArrowRight, UserRoundPlus } from "lucide-react";
import { api, message } from "./api";
import type { CaseResult } from "./caseTypes";
import { personName } from "./CustomerCase";
import "./audit.css";

export const assessorTabs = [
  "Übersicht",
  "Fragen",
  "Nachweise",
  "Bewertung",
  "Bericht",
  "Prüfspur",
] as const;
export type AssessorTab = (typeof assessorTabs)[number];
const auditLabels = (): Record<string, string> => ({
  "portal.pdf.created": t("Berichts-PDF erstellt", "Report PDF generated"),
  "portal.anchor.signed": t("Wallet-Signatur für den Fingerprint erhalten", "Wallet signature for the fingerprint received"),
  "portal.anchor.confirmed": t("Verankerung des Fingerprints auf Cardano bestätigt", "Fingerprint anchoring on Cardano confirmed"),
  "portal.invoice.issued": t("Rechnung angefordert und ausgestellt", "Invoice requested and issued"),
  "portal.invoice.paid": t("Zahlungseingang zur Rechnung verbucht", "Invoice payment recorded"),
  "portal.fee.signed": t("Wallet-Signatur für die tADA-Zahlung erhalten", "Wallet signature for the tADA payment received"),
  "portal.fee.paid": t("tADA-Zahlung auf Cardano bestätigt", "tADA payment confirmed on Cardano"),
  "portal.pdf.requested": t("Berichts-PDF nach Zahlung angefordert", "Report PDF requested after payment"),
  "portal.pdf.sent": t("Server hat die Berichts-PDF gesendet", "Server sent the report PDF"),
  "process.case_claimed": t("Fall übernommen", "Case claimed"),
  "process.team_assigned": t("Senior zugeordnet", "Senior Assessor assigned"),
  "process.junior_added": t("Junior hinzugefügt", "Junior added"),
  "process.team_reassigned": t("Team geändert", "Team changed"),
  "questionnaire.prepared": t("Fragebogen bereitgestellt", "Questionnaire shared"),
  "scope.sent_for_customer_review": t("Angebot gesendet", "Offer sent"),
  "scope.customer_confirmed": t("Angebot angenommen", "Offer accepted"),
  "tasks.selection_published": t("Fragebogen bereitgestellt", "Questionnaire made available"),
  "task.drafted": t("Antwortentwurf gespeichert", "Answer draft saved"),
  "task.save": t("Antwort gespeichert", "Answer saved"),
  "task.submit": t("Antworten eingereicht", "Answers submitted"),
  "task.submitted": t("Antwort eingereicht", "Answer submitted"),
  "process.draft_sent": t("Bericht zur Faktenprüfung gesendet", "Report sent for fact-checking"),
  "process.senior_approved": t("Bericht freigegeben", "Report released"),
  "case.requested": t("Assessment angefragt", "Assessment requested"),
  "case.imported": t("Auftrag übernommen", "Assessment imported"),
  "pilot.acknowledged": t("Pilothinweise bestätigt", "Pilot information acknowledged"),
  "gate.previewed": t("Kundenvorschau erstellt", "Customer preview generated"),
  "process.order_confirmed": t("Auftrag bestätigt", "Assessment confirmed"),
  "process.participants_named": t("Ansprechpersonen benannt", "Contacts added"),
  "process.assessment_started": t("Bewertung begonnen", "Review started"),
  "process.fact_feedback": t("Faktenprüfung beantwortet", "Fact-check response received"),
  "process.submitted_to_senior": t("Zur Freigabe vorgelegt", "Submitted for approval"),
  "process.senior_returned": t("Zur Überarbeitung zurückgegeben", "Returned for revision"),
  "process.report_delivered": t("Bericht übermittelt", "Report delivered"),
  "process.customer_decision": t("Kundenentscheidung erfasst", "Customer decision recorded"),
  "process.measures_entitlement_recorded": t("Tarif für Maßnahmen bestätigt", "Action management plan confirmed"),
  "process.measures_plan_submitted": t("Maßnahmenplan eingereicht", "Action plan submitted"),
  "process.measures_portal_activated": t("Maßnahmen freigeschaltet", "Action management enabled"),
  "process.stopped": t("Auftrag gestoppt", "Assessment stopped"),
  "scope.assessor_approved": t("Prüfumfang freigegeben", "Scope approved"),
  "scope.change_requested": t("Änderung des Prüfumfangs angefragt", "Scope change requested"),
  "scope.customer_input_saved": t("Kundenangaben gespeichert", "Customer details saved"),
  "scope.customer_input_reviewed": t("Kundenangaben geprüft", "Customer details reviewed"),
  "scope.editorial_approved": t("Redaktionelle Korrektur freigegeben", "Editorial correction approved"),
  "scope.feedback_resolved": t("Rückfrage zum Umfang geklärt", "Scope question resolved"),
  "scope.questionnaire_catalogue_updated": t("Fragenkatalog aktualisiert", "Question catalogue updated"),
  "scope.reopened": t("Prüfumfang wiedereröffnet", "Scope reopened"),
  "scope.reopening_undone": t("Wiedereröffnung rückgängig gemacht", "Reopening undone"),
  "scope.send_withdrawn": t("Versand zurückgezogen", "Offer withdrawn"),
  "scope.updated": t("Prüfumfang aktualisiert", "Scope updated"),
  "review.question_decided": t("Frage bewertet", "Question reviewed"),
  "review.question_drafted": t("Bewertungsentwurf zur Frage gespeichert", "Draft question review saved"),
  "review.decided": t("Kriterium bewertet", "Criterion reviewed"),
  "review.drafted": t("Bewertungsentwurf zum Kriterium gespeichert", "Draft criterion review saved"),
  "evidence.uploaded": t("Nachweis hochgeladen", "Evidence uploaded"),
  "evidence.extracted": t("Nachweis ausgelesen", "Evidence text extracted"),
  "source.portal_intake": t("Nachweis als Quelle registriert", "Evidence registered as a source"),
  "source.proxy_intake": t("Nachweis im Auftrag erfasst", "Evidence recorded on behalf of the company"),
  "source.read": t("Quellen eingesehen", "Sources viewed"),
  "inspection.read": t("Begehung eingesehen", "Inspection viewed"),
  "inspection.drafted": t("Begehung angelegt", "Inspection created"),
  "inspection.edited": t("Begehung bearbeitet", "Inspection updated"),
  "inspection.submitted": t("Begehung zur Prüfung eingereicht", "Inspection submitted for review"),
  "gate_3.inspection_approved": t("Begehung bestätigt", "Inspection approved"),
  "gate_3.inspection_rejected": t("Begehung abgelehnt", "Inspection rejected"),
  "gate_3.inspection_reopened": t("Begehung wieder geöffnet", "Inspection reopened"),
  "source.original_read": t("Original abgerufen", "Original accessed"),
  "source.ai_read": t("Quelle für Serafin abgerufen", "Source accessed for Serafin"),
  "task.published": t("Aufgabe veröffentlicht", "Task published"),
  "task.requested": t("Aufgabe angefordert", "Task requested"),
  "work_item.created": t("Anfrage erstellt", "Request created"),
  "work_item.publish": t("Anfrage gesendet", "Request sent"),
  "work_item.edit": t("Anfrage bearbeitet", "Request edited"),
  "work_item.revise": t("Anfrage aktualisiert", "Request updated"),
  "work_item.start": t("Bearbeitung begonnen", "Work started"),
  "work_item.progress": t("Zwischenstand gespeichert", "Progress saved"),
  "work_item.ask": t("Rückfrage gestellt", "Clarification requested"),
  "work_item.reply": t("Rückfrage beantwortet", "Clarification provided"),
  "work_item.rework": t("Nacharbeit angefordert", "Revision requested"),
  "work_item.withdraw": t("Anfrage zurückgezogen", "Request withdrawn"),
  "work_item.revalidate": t("Anfrage erneut geprüft", "Request reviewed again"),
  "work_item.submit": t("Rückmeldung eingereicht", "Reply submitted"),
  "work_item.verify": t("Nachweis geprüft", "Evidence reviewed"),
  "work_item.acknowledge": t("Antwort bestätigt", "Reply acknowledged"),
  "ai.question.approved": t("Frage für Serafin freigegeben", "Question approved for Serafin"),
  "ai.question.revoked": t("Freigabe der Frage widerrufen", "Question approval revoked"),
  "ai.case.approved": t("Serafin für den Fall freigegeben", "Serafin approved for this case"),
  "ai.case.revoked": t("Serafin-Freigabe für den Fall widerrufen", "Serafin case approval revoked"),
  "ai.scope.approved": t("Serafin für den Prüfumfang freigegeben", "Serafin approved for the scope"),
  "ai.scope.revoked": t("Serafin-Freigabe für den Prüfumfang widerrufen", "Serafin scope approval revoked"),
  "ai.questionnaire.approved": t("Serafin für die Fragenauswahl freigegeben", "Serafin approved for question selection"),
  "ai.questionnaire.revoked": t("Serafin-Freigabe für die Fragenauswahl widerrufen", "Serafin question selection approval revoked"),
  "ai.source.released": t("Quelle für Serafin freigegeben", "Source approved for Serafin"),
  "ai.source.revoked": t("Quellenfreigabe widerrufen", "Source approval revoked"),
  "ai.source.requested": t("Serafin-Entwurf angefordert", "Serafin draft requested"),
  "ai.source.generated": t("Serafin hat die Quelle ausgewertet", "Serafin analysed the source"),
  "ai.source.failed": t("Serafin-Entwurf nicht erstellt", "Serafin draft could not be created"),
  "ai.source.adopted": t("Vorschlag zur Quelle übernommen", "Source suggestion applied"),
  "ai.scope.generated": t("Prüfumfang mit Serafin entworfen", "Scope drafted with Serafin"),
  "ai.scope.reviewed": t("Prüfumfang mit Serafin geprüft", "Scope reviewed with Serafin"),
  "ai.evaluation.preview": t("OpenAI-Vorschau erstellt", "OpenAI preview created"),
  "ai.evaluation.run": t("Serafin-Auswertung erstellt", "Serafin analysis generated"),
  "ai.evaluation.adopted": t("Serafin-Auswertung übernommen", "Serafin analysis applied"),
  "ai.draft.created": t("Serafin-Entwurf erstellt", "Serafin draft created"),
  "ai.chat.run": t("Serafin im Chat gefragt", "Serafin asked in chat"),
  "ai.assistant.run": t("Serafin aufgerufen", "Serafin used"),
  "change_impact.needs_review": t("Änderung erfordert Prüfung", "Change requires review"),
  "cycle.requested": t("Folgeprüfung angefragt", "Follow-up requested"),
  "cycle.followed_up": t("Folgeprüfung angelegt", "Follow-up created"),
  "ux.feedback": t("Feedback gesendet", "Feedback sent"),
});
type Endpoint = (path: string) => string;
type Person = { name: string; email: string };
type AuditItem = {
  id: string; at: string; action: string; role: string; actor?: number;
  criterion_id?: string; question_id?: string; request_type?: string;
  question_count?: number; result?: string; gate?: string; phase?: string;
  direct?: boolean; duplicate?: boolean;
};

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
  if (tab === "Prüfspur") return <Audit key={c.id} record={c} endpoint={endpoint} />;
  if (tab === "Fragen") {
    const tasks = (c.tasks ?? []).filter((task) => task.status !== "Entwurf");
    return (
      <section className="card sheet assessor-detail">
        <h2>{t("Freigegebene Fragen", "Released questions")}</h2>
        {!tasks.length && (
          <p>
            {t("Die Fragen erscheinen hier, sobald der Kunde den Prüfumfang bestätigt hat.", "Questions will appear here once the customer confirms the scope.")}
          </p>
        )}
        {tasks.map((task) => {
          const criterion = c.criteria?.find(
            (item) => item.id === task.criterion_id,
          );
          return (
            <details key={task.id}>
              <summary>
                {catalog(criterion?.title) || task.criterion_id}
                <span className="chip mute">{caseText(task.status)}</span>
              </summary>
              {(criterion?.subquestions ?? []).map((q) => {
                const answer = task.sub_answers?.[q.id];
                return (
                  <div key={q.id} className="block">
                    <strong>{catalog(q.question)}</strong>
                    {q.norm_element && (
                      <span className="lbl">{catalog(q.norm_element)}</span>
                    )}
                    {answer?.answer && (
                      <p>
                        {answer.answer.split(" | ").map(v=>catalog(caseText(v))).join(" · ")}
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
        <h2>{t("Nachweise", "Evidence")}</h2>
        {!c.evidence?.length && (
          <p>{t("Für diesen Fall wurden noch keine Nachweise angefügt.", "No evidence has been attached to this case yet.")}</p>
        )}
        {c.evidence?.map((file) => (
          <div className="assessor-meta-row" key={file.id}>
            <strong>{file.name}</strong>
            <span>{caseText(file.status)}</span>
          </div>
        ))}
        {c.evidence?.length && !c.third_party ? (
          <button className="btn q" onClick={workspace}>
            {t("Originale und Nachweisprüfung", "Original files and evidence review")} <ArrowRight size={16} />
          </button>
        ) : null}
      </section>
    );
  return null;
}

function Audit({ record, endpoint }: { record: CaseResult["case"]; endpoint: Endpoint }) {
  const labels = auditLabels();
  const [events, setEvents] = useState<AuditItem[] | null>(null),
    [error, fail] = useState("");
  const [refresh, reload] = useState(0);
  const url = endpoint("/cases/" + record.id + "/audit");
  useEffect(() => {
    let active = true;
    fail("");
    setEvents(null);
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
  }, [url, record.revision, refresh]);
  return (
    <section className="card sheet assessor-detail xp-audit">
      <div className="xp-audit-head">
        <h2>{t("Prüfspur", "Audit trail")}</h2>
        <button type="button" className="btn q" onClick={() => reload(n => n + 1)}>
          {t("Aktualisieren", "Refresh")}
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !events ? (
        <p role="status">{t("Prüfspur wird geladen …", "Loading audit trail …")}</p>
      ) : !events.length ? (
        <p>{t("Es gibt noch keine Einträge.", "No entries yet.")}</p>
      ) : (
        <AuditList events={events} record={record} labels={labels} />
      )}
    </section>
  );
}

export function AuditList({ events, record, labels = auditLabels() }: {
  events: AuditItem[]; record: Pick<CaseResult["case"], "criteria">; labels?: Record<string, string>;
}) {
  const [role, select] = useState("");
  const roles = new Map([
    ["customer", t("Unternehmen", "Company")], ["junior", "Junior Consultant"],
    ["senior", "Senior Assessor"], ["team", t("Administration", "Administrator")],
    ["ai_assistant", "Serafin"],
    ["system", t("System", "System")],
  ]);
  const context = new Map([
    ["clarification", t("Rückfrage", "Clarification")],
    ["evidence_request", t("Nachweisanforderung", "Evidence request")],
    ["measure_minimum", t("Mindestmaßnahme", "Minimum action")],
    ["measure_ideal", t("Empfohlene Maßnahme", "Recommended action")],
    ["send-draft", t("Berichtsentwurf", "Draft report")],
    ["deliver-report", t("Prüfbericht", "Assessment report")],
    ["confirm-order", t("Auftrag", "Order")], ["stop", t("Abbruch", "Cancellation")],
  ]);
  const timestamp = new Intl.DateTimeFormat(t("de-DE", "en-GB"), {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const available = Array.from(roles).filter(([id]) => events.some(e => e.role === id));
  const showRole = available.some(([id]) => id === role) ? role : "";
  const selected = events.map((e, i) => ({ e, number: i + 1 })).filter(({ e }) => !showRole || e.role === showRole);
  return <>
    <div className="xp-audit-tools">
      <span>{selected.length} {t("von", "of")} {events.length} · {t("Älteste zuerst", "Oldest first")} · {timestamp.resolvedOptions().timeZone}</span>
      <select aria-label={t("Nach Rolle filtern", "Filter by role")} value={showRole} onChange={event => select(event.target.value)}>
        <option value="">{t("Alle Rollen", "All roles")}</option>
        {available.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
    <ol className="xp-audit-list">
      {selected.map(({ e, number }) => {
        const criterion = record.criteria?.find(k => k.id === e.criterion_id);
        const question = criterion?.subquestions?.find(q => q.id === e.question_id);
        const title = e.direct ? t("Angebot angenommen und Assessment beauftragt", "Offer accepted and assessment ordered")
          : e.duplicate ? t("Vorhandenen Nachweis erneut zugeordnet", "Existing evidence linked again")
          : e.action === "review.decided" && e.question_id ? t("Frage bewertet und Kriterium abgeschlossen", "Question reviewed and criterion completed")
          : e.phase === "preview" ? t("Quellen für die OpenAI-Vorschau abgerufen", "Sources retrieved for the OpenAI preview")
          : e.phase === "generation" ? t("Vorschau bestätigt und Quellen für Serafin abgerufen", "Preview confirmed and sources retrieved for Serafin")
          : Object.hasOwn(labels, e.action) ? labels[e.action] : t("Fallaktivität protokolliert", "Case activity recorded");
        const description = [
          context.get(e.request_type || e.gate || ""), question?.code, catalog(criterion?.title),
          !question && e.question_count ? e.question_count + " " + (e.question_count === 1 ? t("Frage", "question") : t("Fragen", "questions")) : "",
          e.result ? catalog(caseText(e.result)) : "",
        ].filter(Boolean).join(" · ");
        return <li key={e.id} value={number}>
          <div className="xp-audit-when">
            <span>#{number}</span>
            <time dateTime={e.at}>{timestamp.format(new Date(e.at))}</time>
          </div>
          <div className="xp-audit-event">
            <strong>{title}</strong>
            {description && <span>{description}</span>}
            {question && <span>{catalog(question.question)}</span>}
          </div>
          <span className="xp-audit-role">
            {roles.get(e.role) || t("System", "System")}{e.actor && e.actor > 1 ? " " + e.actor : ""}
          </span>
        </li>;
      })}
    </ol>
  </>;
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
        <h2>{t("Prüfteam", "Assessment team")}</h2>
        {canEdit && !editing && (
          <button
            className="btn q"
            disabled={busy}
            onClick={() => void begin()}
          >
            <UserRoundPlus size={16} />{" "}
            {admin ? t("Team zuordnen", "Assign team") : t("Junior hinzufügen", "Add junior")}
          </button>
        )}
      </div>
      <div className="assessor-meta-row">
        <span>Senior Assessor</span>
        <strong>{senior || t("Noch nicht zugeordnet", "Unassigned")}</strong>
      </div>
      {junior && (
        <div className="assessor-meta-row">
          <span>{t("Junior-Prüfer","Junior assessor")}</span>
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
                <option value="">{t("Bitte auswählen", "Select")}</option>
                {staff?.senior.map((email) => (
                  <option key={email}>{email}</option>
                ))}
              </select>
            </label>
          )}
          {(!admin || senior) && (
            <label>
              {admin ? t("Junior (optional)", "Junior (optional)") : t("Name oder E-Mail suchen", "Search by name or email")}
              {admin ? (
                <select
                  value={juniorChoice}
                  onChange={(e) => setJunior(e.target.value)}
                >
                  <option value="">{t("Kein Junior", "No junior")}</option>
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
            <p>{t("Für diesen Fall ist derzeit kein Junior verfügbar.", "No junior is currently available for this case.")}</p>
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
              {admin ? t("Zuordnung speichern", "Save assignment") : t("Hinzufügen", "Add")}
            </button>
            <button type="button" className="btn q" onClick={() => edit(false)}>
              {t("Abbrechen", "Cancel")}
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
