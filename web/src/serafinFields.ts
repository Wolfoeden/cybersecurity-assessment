import type {QuestionReview,QuestionRun} from "./caseTypes";
import { t } from "./locale";

// Deliberately exclude all fields that attest to work carried out by a human.
export function suggestions() {
  return {
    fulfillment:t("Ergebnis","Result"), finding:t("Feststellung","Finding"), rationale:t("Begründung","Rationale"),
    review_plan:t("Prüfplan","Review plan"), recommendation:t("Empfehlung","Recommendation"),
    impact:t("Auswirkung","Impact"), likelihood:t("Wahrscheinlichkeit","Likelihood"), risk:t("Risiko","Risk"),
    finding_target_date:t("Zieltermin","Target date"), finding_verification:t("Nachprüfung","Verification"),
  };
}
export type SuggestedKey = keyof ReturnType<typeof suggestions>;
export const suggestionKeys = Object.keys(suggestions()) as SuggestedKey[];

export function applySuggestions(before:QuestionReview,run:QuestionRun,replace:boolean,plan:boolean) {
  const d=run.draft;
  const result=run.recommendation;
  const deviation=result==="teilweise erfüllt" || result==="nicht erfüllt";
  const values:Partial<Pick<QuestionReview,SuggestedKey>>={
    fulfillment:result,
    finding:d?.finding || run.claims?.map(c=>c.statement).join("\n").slice(0,4000),
    rationale:d?.rationale || run.missing_information,
    review_plan:d?.check_plan || run.review_plan,
    recommendation:deviation || (plan && result==="nicht ausreichend beurteilbar")
      ? d?.recommendation || run.missing_information : undefined,
  };
  if(plan && deviation && d){
    values.risk=d.risk;
    values.finding_verification=d.finding_verification;
    // Keep an assessor's risk estimate together. Do not mix it with half a model estimate.
    if(replace || (!before.impact && !before.likelihood)) {
      values.impact=d.impact;
      values.likelihood=d.likelihood;
      values.finding_target_date=d.finding_target_date;
    }
  }
  const next={...before};
  const changed:SuggestedKey[]=[];
  for(const key of suggestionKeys) {
    const existing = key==="recommendation" ? before.recommendation??before.measure_minimum : before[key];
    if(!replace && existing)continue;
    const value=values[key];
    if(value && existing!==value) {
      Object.assign(next,{[key]:value});
      changed.push(key);
    }else if(!value && replace && existing) {
      delete next[key];
    }
  }
  if(replace)delete next.measure_minimum;
  return {next,changed};
}
