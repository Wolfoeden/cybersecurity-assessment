// Shapes of the existing XPORTAL case API as the portal receives them.
export type Membership = {
  tenant_id: string;
  role: "admin" | "senior_assessor" | "consultant" | "customer";
};
export type Summary = {
  id: string;
  client?: string;
  product?: string;
  service_label?: string;
  step_label: string;
  role_label: string;
  next_action?: { label: string };
  waiting_for?: string;
};
export type Answer = { answer: string; note: string };
export type Task = {
  id: string;
  criterion_id: string;
  status: string;
  answer?: string;
  note?: string;
  sub_answers?: Record<string, Answer>;
};
export type StructuredQuestion = {
  code?: string;
  type?: string;
  options?: {key:string;label:string}[];
  condition?: {question_id:string;any_of:string[]};
};
export type Question = StructuredQuestion & {
  id: string;
  question: string;
  norm_element?: string;
  proof?: string;
  why?: string;
};
export type Criterion = {
  id: string;
  title: string;
  must_effectiveness?: boolean;
  subquestions?: Question[];
};
export type WorkItem = {
  id: string;
  type?: string;
  customer_note?: string;
  customer_submitted_at?: string;
  question_text?: string;
  evidence_ids?: string[];
  requires_attachment?: boolean;
  scope_version?: number;
  criterion_id: string;
  question_id?: string;
  title: string;
  description: string;
  due_date?: string;
  status: string;
  needs_review?: boolean;
  assessor_reply?: string;
  expected_evidence?: string;
};
export type Report = {
  id: string;
  scope: string;
  assessor: string;
  senior_approved_at: string;
  warning?: string;
  criteria_snapshot?: Criterion[];
  reviews?: Record<
    string,
    { fulfillment: string; finding: string; rationale: string; question_results?: import("../shared/report-summary").ReportQuestion[] }
  >;
  open_criteria?: string[];
};
export type Participant = {
  name?: string;
  role?: string;
  email?: string;
  phone?: string;
};
export type ThirdParty = {
  legal_form:"SOLE_PROPRIETOR"|"OTHER";
  intake:Record<string, string | string[] | Record<string,number>>;
  triage: {
    criticality_tier:string;
    min_evidence_level:number;
    modules:string[];
      selection?: {
        count:number;
        excluded:Record<string,string[]>;
        conditional:{id:string;code:string}[];
      };
    certificate_claims?:string[];
    open_points?:string[];
    escalations?:string[];
  };
};
export type CaseRecord = {
  intake_input?: {version?:number};
  third_party?: ThirdParty;
  id: string;
  name?: string;
  client?: string;
  product?: string;
  scope?: string;
  objective?: string;
  exclusions?: string;
  revision: number;
  scope_review_status?: string;
  order_deadline?: string | null;
  questionnaire_prepared?: boolean;
  scope_publish_on_confirm?: { question_ids?: string[] } | null;
  scope_sent_message?: string | null;
  questionnaire_publication?: { scope_version: number } | null;
  scope_version?: number;
  scope_client_confirmed?: boolean;
  stopped?: { reason?: string } | null;
  customer_decision?: { at?: string } | null;
  pilot_ack?: Record<string, unknown>;
  tasks?: Task[];
  evidence?: {
    uploaded_by?: string;
    imported_by?: string[];
    id: string;
    name: string;
    status?: string;
    question_ids?: string[];
    criterion_ids?: string[];
    extracted_text?: string;
    extraction_limits?: string;
    has_original?: boolean;
  }[];
  reviews?: Record<string, CriterionReview>;
  question_reviews?: Record<string, QuestionReview>;
  case_ai_available?: boolean;
  question_source_approvals?: Record<string, { id: string; scope_version: number; revoked_at?: string; reference: string }>;
  ai_source_releases?: { id: string; criterion_id: string; question_id?:string; evidence_id: string; excerpt: string; scope_version: number; revoked_at?: string }[];
  agent_runs?: {
    direct_draft?: boolean; stale?: boolean; requested_by?: string; request_revision?: number;
    direct_sources?: {id:string; question_id:string; evidence_id:string; excerpt:string}[];
    question_review?: boolean; question_id?: string; run_id: string; approval_id?: string; at: string;
    claims?: { source_id: string; statement: string; quote: string }[]; recommendation?: string;
    review_plan?: string; missing_information?: string; source_ids?: string[];
    scope_version?: number;
    draft?: {
      check_plan: string; rationale: string; finding: string; recommendation: string;
      risk?: string; impact?: number; likelihood?: number; finding_verification?: string;
      finding_target_date?: string;
    };
    knowledge_sources?: {id:number; key:string; label:string; question_id:string;source_id?:string}[];
  }[];
  question_review_drafts?: Record<string, QuestionReview>;
  ai_evaluations?: Record<string, {
    stale: boolean; scope_version: number; run_id: string;
    questions: { id: string; observation: string; gap?: string; citations: { key: string; ref: string; chunk_id?: number }[] }[];
  }>;
  fact_feedback?: { message?: string; confirmed?: boolean; corrections?: { title: string; proposed: string }[] }[];
  assessment_reference?: string;
  customer_input_editable?: boolean;
  customer_scope_input?: { fields: Record<string, string> };
  participant_suggestions?: Participant[];
  draft?: {
    findings?: {
      criterion_id: string;
      question_results?: import("../shared/report-summary").ReportQuestion[];
      title: string;
      finding: string;
      rationale: string;
      fulfillment?: string;
    }[];
  } | null;
  work_items?: WorkItem[];
  measures_access?: { enabled: boolean; reason?: string };
  reports?: Report[];
  assessment_profile?: {version?:number;methodology?:string;id?:string}|null;
  team_assignment?: { senior?: string | null; junior?: string | null };
  criteria?: Criterion[];
  process?: {
    label?: string;
    waiting_for?: string | null;
    step?: string;
    owner?: string | null;
    // The case API sends names; older payloads sent objects.
    team?: {
      senior?: string | { name: string } | null;
      junior?: string | { name: string } | null;
    } | null;
  };
};
export type CriterionReview = {
  question_results?: import("../shared/report-summary").ReportQuestion[];
  finding: string; fulfillment: string; rationale: string; state: string;
  needs_review?: boolean; scope_version: number;
};
export type QuestionReview = {
  impact?:number; likelihood?:number; risk?:string; risk_score?:number; finding_criticality?:string;
  finding_target_date?:string; finding_verification?:string;
  applicability?:string;
  assessor?: string; at?: string;
  question_source?: { run_id: string; indices: number[]; items: { source_id: string; label: string; quote: string }[] } | null;
  confirmed_citations?: { run_id: string; items: { key: string; ref: string }[] } | null;
  fulfillment: string; finding: string; rationale: string; recommendation?: string; measure_minimum?: string;
  method?: string; check_object?: string; sample?: string; check_reference?: string;
  review_plan?: string;
  check_result?: string; check_limits?: string; effectiveness?: string; strength?: string;
  source?: { id: number; label: string } | null; scope_version: number; needs_review?: boolean;
};
export type QuestionRun = NonNullable<CaseRecord["agent_runs"]>[number];
export type CaseResult = {
  case: CaseRecord;
  viewer: { id: string; case_role: string };
};
export type Invoice = {
  number: string;
  dueDate: string;
  totalCents: number;
  paid: boolean;
  test: boolean;
};
export type Fee = {
  enabled: boolean;
  ada: number;
  address: string;
  state: "open" | "pending" | "paid" | "invoice";
  cardano?: boolean;
  invoice?: Invoice | null;
  quote?: {
    quoteId: string; totalCents: number; taxCents: number; netCents: number; vatBps: number;
    days: number; test: boolean; taxNote: string;
  } | null;
  hash: string | null;
};
// Bericht als PDF mit Fingerprint, den der Prüfer bei der Freigabe verankert.
export type Anchor = {
  report: {
    id: string;
    fingerprint: string;
    signer: string | null;
    hash: string | null;
    state: "open" | "pending" | "anchored";
  } | null;
};
