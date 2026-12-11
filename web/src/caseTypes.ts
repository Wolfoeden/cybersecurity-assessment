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
  sub_answers?: Record<string, Answer>;
};
export type Question = {
  id: string;
  question: string;
  norm_element?: string;
  proof?: string;
  why?: string;
};
export type Criterion = {
  id: string;
  title: string;
  subquestions?: Question[];
};
export type WorkItem = {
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
};
export type Report = {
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
};
export type Participant = {
  name?: string;
  role?: string;
  email?: string;
  phone?: string;
};
export type CaseRecord = {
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
  scope_sent_message?: string | null;
  questionnaire_publication?: { scope_version: number } | null;
  scope_version?: number;
  scope_client_confirmed?: boolean;
  stopped?: { reason?: string } | null;
  customer_decision?: { at?: string } | null;
  pilot_ack?: Record<string, unknown>;
  tasks?: Task[];
  evidence?: {
    id: string;
    name: string;
    status?: string;
    question_ids?: string[];
    has_original?: boolean;
  }[];
  assessment_reference?: string;
  customer_input_editable?: boolean;
  customer_scope_input?: { fields: Record<string, string> };
  participant_suggestions?: Participant[];
  draft?: {
    findings?: {
      criterion_id: string;
      title: string;
      finding: string;
      rationale: string;
    }[];
  } | null;
  work_items?: WorkItem[];
  measures_access?: { enabled: boolean; reason?: string };
  reports?: Report[];
  assessment_profile?: unknown;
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
export type CaseResult = {
  case: CaseRecord;
  viewer: { id: string; case_role: string };
};
// Honorar: einfache Überweisung beim Download des Berichts.
export type Fee = {
  enabled: boolean;
  ada: number;
  address: string;
  state: "open" | "pending" | "paid";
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
