export const options = ["Umgesetzt", "Teilweise umgesetzt", "Offen"] as const;
export type Rating = "Erfüllt" | "Teilweise erfüllt" | "Offen";
export const ratings: Rating[] = ["Erfüllt", "Teilweise erfüllt", "Offen"];
export interface Question {
  code?: string;
  type?: string;
  options?: {key:string;label:string}[];
  condition?: {question_id:string;any_of:string[]};
  id: string;
  title: string;
  topic: string;
  source: string;
  guidance: string;
  example: string;
  points: string[];
}
export const profile = {
  version: "Privilegierte Zugänge · 1.0",
  scope: "Administratorzugänge zum vereinbarten Softwaresystem",
  questions: [
    {
      id: "mfa",
      topic: "Authentisierung",
      title: "Wie sichern Sie die Anmeldung an Administratorkonten ab?",
      source: "Prüfleitfaden Testprofil 1.0, Abschnitt 1",
      guidance:
        "Für jedes Administratorkonto ist ein zweiter Faktor vorgesehen. Ausnahmen werden dokumentiert.",
      example: "Auszug aus der MFA-Konfiguration",
      points: [
        "Betroffene Kontengruppe",
        "Aktivierte Anmelderichtlinie",
        "Datum des Auszugs",
      ],
    },
    {
      id: "review",
      topic: "Berechtigungen",
      title: "Wie prüfen Sie, wer weiterhin Administratorrechte benötigt?",
      source: "Prüfleitfaden Testprofil 1.0, Abschnitt 2",
      guidance:
        "Eine zuständige Person prüft regelmäßig die vergebenen Rechte und dokumentiert das Ergebnis.",
      example: "Protokoll der letzten Rechteprüfung",
      points: [
        "Datum und zuständige Person",
        "Geprüfte Berechtigungen",
        "Ergebnis und offene Punkte",
      ],
    },
  ] satisfies Question[],
};
export interface Answer {
  choice: string;
  note: string;
  evidence: { name: string; text: string } | null;
  marked: boolean;
}
export interface Review {
  rating: Rating;
  finding: string;
  recommendation: string;
}
export interface Chain {
  funding?: string;
  delivery?: string;
  settlement?: string;
  assessorKey?: string;
  customerKey?: string;
}
export interface CaseView {
  scopeConfirmed?: string | null;
  paymentHash?: string;
  id: string;
  name: string;
  status: "draft" | "submitted" | "released";
  revision: number;
  profile: { version:string; scope:string; questions:Question[] };
  answers: Record<string, Answer>;
  reviews: Record<string, Review>;
  senior: string;
  reference: string;
  chain: Chain;
  digest: string | null;
  released: string | null;
}
export interface Identity {
  existingCases?: boolean;
  role: "customer" | "senior" | "pioneer";
  name: string;
  id: string;
}
export const emptyAnswer = (): Answer => ({
  choice: "",
  note: "",
  evidence: null,
  marked: false,
});
