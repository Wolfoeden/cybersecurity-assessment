import React from "react";
import { ArrowRight } from "lucide-react";
import { t } from "./locale";
import { catalog } from "./catalog";
import { caseText } from "./caseText";
import type { Summary } from "./caseTypes";
import { Terrain } from "./shell/Terrain";

export function AssessmentHeading({ company, children }: {
  company?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="xp-banner">
      <Terrain theme={document.documentElement.dataset.theme || "system"} />
      <h1>{company ? t("Meine Assessments", "My assessments") : t("Meine Prüffälle", "My cases")}</h1>
      {children}
    </div>
  );
}

export function AssessmentList({ rows, open, company }: {
  rows: Summary[];
  open: (id: string) => void;
  company?: boolean;
}) {
  return (
    <section className="card sheet xp-assessment-list">
      {!rows.length ? (
        <p className="muted">{company
          ? t("Noch kein Assessment gestartet.", "You have not started an assessment yet.")
          : t("Ihnen sind noch keine Prüffälle zugeordnet.", "No cases are assigned to you yet.")}</p>
      ) : (
        <ul className="caselist">
          {rows.map(c => {
            const action = c.next_action?.label || c.waiting_for;
            return (
              <li key={c.id}>
                <button className="caserow" type="button" onClick={() => open(c.id)}>
                  <span>
                    <span className="lbl mono">
                      {c.id}{!company && c.role_label && " · " + (c.role_label === "Senior Consultant" ? "Senior Assessor" : catalog(caseText(c.role_label)))}
                    </span>
                    <strong>{c.client || c.product || catalog(caseText(c.service_label)) || "Assessment"}</strong>
                    <small>{catalog(action || c.step_label)}</small>
                  </span>
                  {action && c.step_label && c.step_label !== action && (
                    <span className="chip mute">{catalog(c.step_label)}</span>
                  )}
                  <ArrowRight />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
