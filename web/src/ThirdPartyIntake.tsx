import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, PencilLine } from "lucide-react";
import { FeeLabel } from "./Invoices";
import type { Fee } from "./caseTypes";
import { t } from "./locale";
import "./third-party-intake.css";

type Option = readonly [key: string, de: string, en: string];
export const choices = {
  legal_form: [
    ["SOLE_PROPRIETOR", "Einzelunternehmen", "Sole proprietorship"],
    ["OTHER", "Andere Rechtsform", "Other legal form"],
  ],
  "P0.10": [
    ["SOLO_DEV", "Ich arbeite allein", "I work alone"],
    ["SMALL_DEV_TEAM", "2–10 Personen", "2–10 people"],
    ["STANDARD", "11 oder mehr Personen", "11 or more people"],
  ],
  "P0.1": [
    ["SAAS_CLOUD", "SaaS oder Cloud-Dienst", "SaaS or cloud service"],
    ["HOSTING_OPS", "IT-Betrieb oder Hosting", "IT operations or hosting"],
    ["SOFTWARE_DEV", "Softwareentwicklung", "Software development"],
    ["CONSULTING", "Beratung oder Dienstleistung", "Consulting or professional services"],
    ["HARDWARE_PHYSICAL", "Hardware oder Leistung vor Ort", "Hardware or on-site services"],
  ],
  "P0.3": [
    ["PII_GDPR", "Personenbezogene Daten (DSGVO)", "Personal data (GDPR)"],
    ["ART9_SPECIAL_PII", "Besondere Daten wie Gesundheitsdaten (Art. 9 DSGVO)", "Special categories such as health data (GDPR Art. 9)"],
    ["NIS2", "NIS2", "NIS2"],
    ["DORA", "DORA", "DORA"],
    ["NONE", "Nichts davon", "None of these"],
  ],
  "P0.4": [
    ["USER_ACCESS", "Benutzerzugriff", "User access"],
    ["ADMIN_PRIVILEGED", "Admin- oder Sonderrechte", "Admin or privileged access"],
    ["API_INTEGRATION", "API oder Systemverbindung", "API or system integration"],
    ["PHYSICAL_ACCESS", "Zutritt vor Ort", "Physical access"],
    ["NO_ACCESS", "Kein Systemzugriff", "No system access"],
  ],
  "P0.5": [
    ["ISO_27001_SOA", "ISO 27001 inkl. Anwendbarkeitserklärung (SoA)", "ISO 27001 with Statement of Applicability (SoA)"],
    ["SOC2_TYPE_II", "SOC 2 Type II", "SOC 2 Type II"],
    ["BSI_C5", "BSI C5", "BSI C5"],
    ["TISAX", "TISAX", "TISAX"],
    ["NONE", "Keine", "None"],
  ],
  "P0.6": [
    ["EU_EEA_ONLY", "Nur EU oder EWR", "EU or EEA only"],
    ["THIRD_COUNTRY_ADEQUACY", "Auch Drittländer mit Angemessenheitsbeschluss", "Also in countries with an adequacy decision"],
    ["THIRD_COUNTRY_NO_ADEQUACY", "Auch Drittländer ohne Angemessenheitsbeschluss", "Also in countries without an adequacy decision"],
    ["UNKNOWN", "Noch nicht geklärt", "Not yet known"],
  ],
  "P0.7": [
    ["NONE", "Nein", "No"],
    ["YES_NO_DATA", "Ja, ohne Datenzugriff", "Yes, without data access"],
    ["YES_WITH_DATA", "Ja, mit Zugriff auf Kundendaten", "Yes, with access to customer data"],
    ["UNKNOWN", "Noch nicht geklärt", "Not yet known"],
  ],
  "P0.8": [
    ["NO", "Nein", "No"],
    ["INTERNAL_ONLY", "Ja, ohne Kundendaten oder Einfluss auf Entscheidungen", "Yes, without customer data or influence on decisions"],
    ["PROCESSES_CUSTOMER_DATA", "Ja, für Kundendaten oder Entscheidungen", "Yes, for customer data or decisions"],
    ["UNKNOWN", "Noch nicht geklärt", "Not yet known"],
  ],
  "P0.9": [
    ["SELECTION", "Anbieterauswahl", "Vendor selection"],
    ["PRE_GOLIVE", "Vor dem Produktivstart", "Before go-live"],
    ["REASSESSMENT", "Wiederholungsprüfung", "Reassessment"],
    ["MAJOR_CHANGE", "Wesentliche Änderung", "Major change"],
  ],
  "SD.3.2": [
    ["A", "Der Kunde betreibt die Systeme selbst", "The customer operates the systems"],
    ["B", "Ein von uns beauftragter Dienstleister betreibt die Systeme", "A provider we contract operates the systems"],
    ["C", "Wir betreiben die Systeme selbst", "We operate the systems ourselves"],
    ["OTHER", "Wir teilen den Betrieb mit anderen", "We share operations with others"],
    ["NOT_APPLICABLE", "Kein Systembetrieb im Auftrag", "No systems in operation for this contract"],
    ["UNKNOWN", "Noch nicht geklärt", "Not yet known"],
  ],
  "P0.11": [
    ["PROVIDE", "Wir bieten einen eigenen Cloud- oder SaaS-Dienst an", "We provide our own cloud or SaaS service"],
    ["RESELL", "Wir vertreiben einen fremden Cloud-Dienst weiter", "We resell another provider’s cloud service"],
    ["USE", "Wir nutzen einen Cloud-Dienst für den Kundenauftrag", "We use a cloud service to deliver this contract"],
    ["NONE", "Keine Cloud-Dienste im Auftrag", "No cloud services in this contract"],
    ["UNKNOWN", "Noch nicht geklärt", "Not yet known"],
  ],
  "P0.12": [
    ["CUSTOMER", "Der Kunde allein", "The customer alone"],
    ["HOSTING_PROVIDER", "Ein von uns beauftragter Dienstleister", "A provider we contract"],
    ["VENDOR", "Wir selbst", "We are responsible"],
    ["SHARED", "Verteilte Verantwortung", "Shared responsibility"],
    ["NONE", "Es gibt keine Datensicherung", "Data is not backed up"],
    ["NOT_APPLICABLE", "Keine zu sichernden Daten im Auftrag", "No data to back up for this contract"],
    ["UNKNOWN", "Noch nicht geklärt", "Not yet known"],
  ],
} as const satisfies Record<string, readonly Option[]>;
type Key = keyof typeof choices;
type Value<K extends Key> = (typeof choices)[K][number][0];
type Multi = "P0.1" | "P0.3" | "P0.4" | "P0.5";
type Level = 1 | 2 | 3;
type Cia = Record<"CONFIDENTIALITY" | "INTEGRITY" | "AVAILABILITY", Level>;
type Triage = {
  "P0.1": string[];
  "P0.2": Cia;
  "P0.3": string[];
  "P0.4": string[];
  "P0.5"?: string[];
  "P0.6": string;
  "P0.7": string;
  "P0.8": string;
  "P0.9"?: string;
  "P0.10": Value<"P0.10">;
  "SD.3.2": Value<"SD.3.2">;
  "P0.11": string;
  "P0.12": string;
};
export type ThirdPartyTerms = { fee: Fee; quoteId: string };
export type ThirdPartyRequest = {
  client: string;
  product: string;
  intake: {
    version: 4;
    goals: ["Third-Party-Assessment"];
    legal_form: Value<"legal_form">;
    triage: Triage;
    consent: true;
    pilot_ack: true;
    quoteId: string;
  };
};
type Props = {
  request: (data: ThirdPartyRequest) => void;
  terms: ThirdPartyTerms | null;
  error?: string;
  busy: boolean;
  pilotNote: string;
};
const operational = ["P0.12", "P0.7", "P0.8", "P0.6", "P0.9"] as const;
type OperationalKey = (typeof operational)[number] | "P0.11";
const levels = () => [t("Normal", "Normal"), t("Hoch", "High"), t("Sehr hoch", "Very high")];
const label = ([, de, en]: Option) => t(de, en);

function toggle(values: string[], key: string) {
  if (values.includes(key)) return values.filter(x => x !== key);
  if (key === "NONE") return [key];
  // Physical access and "no system access" can both apply.
  const keep = values.filter(x => x !== "NONE" &&
    (key === "PHYSICAL_ACCESS" || x === "PHYSICAL_ACCESS" || (key !== "NO_ACCESS" && x !== "NO_ACCESS")));
  return [...keep, key];
}

function FeeSummary({ terms }: Pick<Props, "terms">) {
  if (!terms) return <p role="status">{t("Honorar wird geladen …", "Loading fee …")}</p>;
  if (!terms.fee.enabled) return <p>{t("Für dieses Assessment fällt kein Honorar an.", "There is no fee for this assessment.")}</p>;
  return <div className="tp-fee">
    <span>{t("Honorar für den Prüfbericht", "Assessment report fee")}</span>
    <FeeLabel fee={terms.fee} />
    <small>{t("Sie zahlen erst vor dem PDF-Download.", "Payment is due only before you download the PDF.")}</small>
    {terms.fee.cardano !== false && <small>{t("tADA sind Test-ADA auf Cardano Preprod. Netzwerkgebühren kommen hinzu.", "tADA are test tokens on Cardano Preprod. Network fees apply.")}</small>}
  </div>;
}

export function ThirdPartyIntake({ request, terms, busy, error, pilotNote }: Props) {
  const [step, setStep] = useState(0);
  const [revising, setRevising] = useState(false);
  const [client, setClient] = useState("");
  const [product, setProduct] = useState("");
  const [legal, setLegal] = useState<Value<"legal_form">>();
  const [size, setSize] = useState<Value<"P0.10">>();
  const [multiple, setMultiple] = useState<Record<Multi, string[]>>({"P0.1": [], "P0.3": [], "P0.4": [], "P0.5": []});
  const [cia, setCia] = useState<Partial<Cia>>({});
  const [operation, setOperation] = useState<Partial<Record<OperationalKey, string>>>({});
  const [deployment, setDeployment] = useState<Value<"SD.3.2">>();
  const [accepted, setAccepted] = useState("");
  const [ack, setAck] = useState(false);
  const [invalid, setInvalid] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const problem = useRef<HTMLParagraphElement>(null);
  const submitted = useRef(false);
  const offersCloud = multiple["P0.1"].includes("SAAS_CLOUD");
  const noSoftware = !multiple["P0.1"].some(x => ["SOFTWARE_DEV", "SAAS_CLOUD", "HOSTING_OPS"].includes(x));
  const location = deployment === "NOT_APPLICABLE" && !noSoftware ? undefined : deployment;
  const externalHost = location === "B" || operation["P0.12"] === "HOSTING_PROVIDER";
  const cloud = offersCloud && ["NONE", "USE"].includes(operation["P0.11"] ?? "") ? "" : operation["P0.11"];
  const subcontractor = externalHost && operation["P0.7"] === "NONE" ? "" : operation["P0.7"];
  const steps = [
    t("Unternehmen", "Company"), t("Leistung und Zugriffe", "Service and access"),
    t("Daten und Schutzbedarf", "Data protection needs"), t("Betrieb und Nachweise", "Operations and evidence"),
    t("Auftrag bestätigen", "Confirm assessment"),
  ];
  const last = step === steps.length - 1;
  const dimensions = [
    ["CONFIDENTIALITY", t("Vertraulichkeit", "Confidentiality"), t("Unbefugte sehen Daten.", "Unauthorised people see data.")],
    ["INTEGRITY", t("Integrität", "Integrity"), t("Daten werden verfälscht.", "Data is altered incorrectly.")],
    ["AVAILABILITY", t("Verfügbarkeit", "Availability"), t("Der Dienst fällt aus.", "The service goes offline.")],
  ] as const;
  const titles = {
    "P0.11": t("Cloud-Dienste", "Cloud services"),
    "P0.12": t("Verantwortung für Backups", "Backup responsibility"),
    "P0.6": t("Standorte", "Locations"),
    "P0.7": t("Unterauftragnehmer", "Subcontractors"),
    "P0.8": t("KI-Einsatz", "AI use"),
    "P0.9": t("Projektphase", "Project stage"),
  };
  const confirmed = !!terms?.quoteId && accepted === terms.quoteId;

  useEffect(() => {
    if (!busy) submitted.current = false;
    if (error) problem.current?.scrollIntoView({block: "nearest"});
  }, [busy, error]);
  function move(index: number, edit=false) {
    setInvalid("");
    setAccepted("");
    setRevising(edit);
    setStep(index);
    requestAnimationFrame(() => {
      heading.current?.focus({preventScroll: true});
      heading.current?.scrollIntoView({block: "nearest"});
    });
  }
  function next(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || submitted.current) return;
    const missing = event.currentTarget.querySelector<HTMLInputElement | HTMLSelectElement>("input:invalid, select:invalid");
    if (missing) {
      setInvalid(missing.name);
      missing.focus();
      return;
    }
    if (revising) {
      if (!location || !cloud) return move(1, true);
      if (!subcontractor) return move(3, true);
      return move(steps.length - 1);
    }
    if (!last) return move(step + 1);
    if (!terms || !confirmed || !ack || !size || !legal) return;
    const { CONFIDENTIALITY, INTEGRITY, AVAILABILITY } = cia;
    if (!CONFIDENTIALITY || !INTEGRITY || !AVAILABILITY) return move(2);
    if (!location || !cloud) return move(1);
    if (!operation["P0.6"] || !subcontractor || !operation["P0.8"] || !operation["P0.12"]) return move(3);
    const triage: Triage = {
      "P0.1": multiple["P0.1"],
      "P0.2": { CONFIDENTIALITY, INTEGRITY, AVAILABILITY },
      "P0.3": multiple["P0.3"], "P0.4": multiple["P0.4"],
      "P0.6": operation["P0.6"], "P0.7": subcontractor, "P0.8": operation["P0.8"],
      "P0.10": size, "P0.11": cloud, "P0.12": operation["P0.12"], "SD.3.2": location,
    };
    if (multiple["P0.5"].length) triage["P0.5"] = multiple["P0.5"];
    if (operation["P0.9"]) triage["P0.9"] = operation["P0.9"];
    submitted.current = true;
    request({
      client: client.trim(), product: product.trim(),
      intake: {version: 4, goals: ["Third-Party-Assessment"], legal_form: legal,
        triage, consent: true, pilot_ack: true, quoteId: terms.quoteId},
    });
  }
  function required(id: string) {
    if (invalid !== id) return null;
    return <span className="tp-required" id="tp-missing" role="alert">
      {id === "client" ? t("Geben Sie mindestens zwei Zeichen ein.", "Enter at least two characters.")
        : id === "product" ? t("Benennen Sie die Leistung.", "Enter the service.")
        : t("Treffen Sie bitte eine Auswahl.", "Select an option.")}
    </span>;
  }
  function group(id: Key, title: string) {
    const multi = id === "P0.1" || id === "P0.3" || id === "P0.4" || id === "P0.5";
    const current = multi ? multiple[id] : [id === "legal_form" ? legal : id === "P0.10" ? size : location];
    return <fieldset aria-describedby={invalid === id ? "tp-missing" : undefined}>
      <legend>{title}</legend>
      {required(id)}
      <div className={"tp-options" + (id === "P0.10" ? " tp-three" : "")}>
        {choices[id].map(option => {
          const value = option[0];
          if (value === "NOT_APPLICABLE" && !noSoftware) return null;
          return <label key={value}>
            <input type={multi ? "checkbox" : "radio"} name={id} value={value}
              required={id !== "P0.5" && (!multi || !current.length)}
              checked={current.some(v => v === value)}
              onChange={() => {
                if (multi) setMultiple({...multiple, [id]: toggle(multiple[id], value)});
                else if (id === "legal_form") setLegal(value as Value<"legal_form">);
                else if (id === "P0.10") setSize(value as Value<"P0.10">);
                else setDeployment(value as Value<"SD.3.2">);
              }} />
            <span>{label(option)}</span>
          </label>;
        })}
      </div>
    </fieldset>;
  }
  function select(id: OperationalKey, prompt: string) {
    const value = id === "P0.11" ? cloud : id === "P0.7" ? subcontractor : operation[id];
    const optional = id === "P0.9";
    return <label key={id}>{prompt}
      <select name={id} required={!optional} value={value || ""}
        aria-invalid={invalid === id} aria-describedby={invalid === id ? "tp-missing" : undefined}
        onChange={e => setOperation({...operation, [id]: e.target.value})}>
        <option value="">{optional ? t("Keine Angabe", "Not specified") : t("Bitte auswählen", "Select an option")}</option>
        {choices[id].map(o => {
          if (id === "P0.11" && offersCloud && ["NONE", "USE"].includes(o[0])) return null;
          if (id === "P0.7" && externalHost && o[0] === "NONE") return null;
          return <option key={o[0]} value={o[0]}>{label(o)}</option>;
        })}
      </select>
      {required(id)}
      {id === "P0.7" && externalHost && <small>{t("Beauftragte Hosting- und Backup-Anbieter zählen dazu.", "Include hosting and backup providers you contract.")}</small>}
    </label>;
  }
  const summary = (id: Key, selected: (string | undefined)[]) =>
    choices[id].filter(([key]) => selected.includes(key)).map(label).join(", ");
  const review = [
    [client.trim(), product.trim(), summary("legal_form", [legal]), summary("P0.10", [size])],
    [summary("P0.1", multiple["P0.1"]), summary("P0.4", multiple["P0.4"]), summary("SD.3.2", [location]), titles["P0.11"] + " – " + summary("P0.11", [cloud])],
    [summary("P0.3", multiple["P0.3"]), ...dimensions.map(([key, name]) => name + " · " + (levels()[(cia[key] || 0)-1] || ""))],
    [multiple["P0.5"].length && t("Nachweise – ", "Evidence – ") + summary("P0.5", multiple["P0.5"]),
      ...operational.map(id => operation[id] && titles[id] + " – " + summary(id, [operation[id]]))],
  ];

  return <div className="tp-intake">
    <form className="card sheet tp-main" onSubmit={next} noValidate aria-busy={busy}
      onChange={() => setInvalid("")}>
      <header>
        <div className="tp-meta"><span>Third-Party Assessment</span>
          <span>{t("Schritt ", "Step ")}{step + 1}{t(" von ", " of ")}{steps.length}</span></div>
        <div className="tp-progress" aria-hidden="true">{steps.map((name, i) => <i key={name} data-reached={i <= step} />)}</div>
        <h2 tabIndex={-1} ref={heading}>{steps[step]}</h2>
      </header>
      <fieldset disabled={busy} className="tp-fields" key={step}>
        {step === 0 && <>
          <p>{t("Beschreiben Sie Ihr Unternehmen und die Leistung, die Sie für Kunden erbringen. Daraus entsteht Ihr Fragebogen.", "Tell us about your company and the service you provide to customers. We use these details to tailor your questionnaire.")}</p>
          <div className="tp-inputs">
            <label>{t("Name des Unternehmens", "Company name")}
              <input name="client" autoComplete="organization" value={client} required maxLength={160} pattern=".*\S.*\S.*"
                aria-invalid={invalid === "client"} onChange={e => setClient(e.target.value)} />
              {required("client")}
            </label>
            <label>{t("Dienstleistung oder Produkt", "Service or product")}
              <input name="product" value={product} required maxLength={160} pattern=".*\S.*"
                placeholder={t("z. B. Betrieb eines Kundenportals", "e.g. Hosting a customer portal")}
                aria-invalid={invalid === "product"} onChange={e => setProduct(e.target.value)} />
              {required("product")}
            </label>
          </div>
          {group("legal_form", t("Welche Rechtsform hat Ihr Unternehmen?", "What is your company’s legal form?"))}
          {group("P0.10", t("Wie viele Personen arbeiten im Unternehmen, Sie eingeschlossen?", "How many people work at the company, including you?"))}
        </>}
        {step === 1 && <>
          <p>{t("Wählen Sie für diese Leistung alles aus, was zutrifft.", "Select all that apply to this service.")}</p>
          {group("P0.1", t("Welche Leistungen erbringen Sie?", "Which services do you provide?"))}
          {group("P0.4", t("Welche Zugriffe erhalten Sie beim Kunden?", "What access do customers give you?"))}
          <div className="tp-inputs tp-wide">
            {select("P0.11", t("Welche Rolle spielen Cloud-Dienste oder SaaS in diesem Auftrag?", "How does this contract involve cloud services or SaaS?"))}
          </div>
          {group("SD.3.2", t("Wer betreibt die Systeme für diese Leistung?", "Who operates the systems for this service?"))}
        </>}
        {step === 2 && <>
          {group("P0.3", t("Welche Daten oder Vorgaben betreffen die Leistung?", "Which data or requirements apply?"))}
          <div className="tp-matrix">
            <h3>{t("Wie schwer wären die Folgen für Ihre Kunden?", "How serious would the impact be for customers?")}</h3>
            <p>{t("Wählen Sie für jedes Szenario den nötigen Schutzbedarf.", "Choose the protection level required for each scenario.")}</p>
            {dimensions.map(([id, name, example]) => <fieldset key={id} aria-describedby={invalid === id ? "tp-missing" : undefined}>
              <legend>{name}<small>{example}</small></legend>
              {required(id)}
              <div className="tp-options tp-three">
                {levels().map((level, i) => <label key={level}>
                  <input type="radio" name={id} value={i + 1} required checked={cia[id] === i+1}
                    onChange={() => setCia({...cia, [id]: (i+1) as Level})} />{level}
                </label>)}
              </div>
            </fieldset>)}
          </div>
        </>}
        {step === 3 && <>
          <p>{t("Beziehen Sie die Angaben auf diesen Auftrag. Bei offenen Punkten wählen Sie „Noch nicht geklärt“. Die zugehörigen Fragen bleiben im Fragebogen.", "Answer for this contract. Choose “Not yet known” if you are unsure. Related questions will stay in the questionnaire.")}</p>
          <div className="tp-inputs tp-operations">
            {select("P0.12", t("Wer verantwortet Datensicherung und Wiederherstellung?", "Who is responsible for backups and recovery?"))}
            {select("P0.7", t("Setzen Sie Unterauftragnehmer ein, und haben diese Zugriff auf Kundendaten?", "Do you use subcontractors, and can they access customer data?"))}
            {select("P0.8", t("Nutzen Sie KI? Verarbeitet sie Kundendaten oder wirkt sie an Entscheidungen mit?", "Do you use AI, and does it process customer data or contribute to decisions?"))}
            {select("P0.6", t("Wo werden Daten verarbeitet oder gespeichert, einschließlich Fernsupport?", "Where is data processed or stored, including remote support?"))}
            {select("P0.9", t("In welcher Phase ist das Vorhaben? (optional)", "What stage is the project at? (optional)"))}
          </div>
          {group("P0.5", t("Welche Zertifikate oder Prüfberichte decken die Leistung ab? (optional)", "Which certificates or reports cover the service? (optional)"))}
        </>}
        {last && <>
          <div className="tp-review">
            {review.map((lines, index) => <div key={index}>
              <button type="button" onClick={() => move(index, true)} aria-label={steps[index] + t(" bearbeiten", " · Edit")}>
                {steps[index]} <PencilLine size={15} />
              </button>
              <p>{lines.filter(Boolean).join(" · ") || t("Keine Angaben", "Not specified")}</p>
            </div>)}
          </div>
          <FeeSummary terms={terms} />
          <label className="tp-confirm">
            <input type="checkbox" name="pilot_ack" checked={ack} onChange={e => setAck(e.target.checked)} />
            <span>{t("Ich habe die Hinweise zur Pilotphase gelesen.", "I have read the pilot information.")}<small>{pilotNote}</small></span>
          </label>
          <label className="tp-confirm">
            <input name="consent" type="checkbox" disabled={!terms} checked={confirmed} onChange={e => setAccepted(e.target.checked ? terms!.quoteId : "")} />
            <span>{terms?.fee.enabled
              ? t("Ich bestätige meine Angaben und beauftrage das Assessment zum angezeigten Honorar.", "I confirm my details and order the assessment for the fee shown.")
              : t("Ich bestätige meine Angaben und beauftrage das Assessment.", "I confirm my details and order the assessment.")}</span>
          </label>
        </>}
      </fieldset>
      {error && <p ref={problem} className="tp-required" role="alert">{error}</p>}
      <div className="tp-actions">
        {step > 0 && <button className="btn q" type="button" disabled={busy} onClick={() => move(step - 1)}>
          <ArrowLeft size={16} />{t("Zurück", "Back")}
        </button>}
        <button className="btn p" type="submit" disabled={busy || (last && (!confirmed || !ack))}>
          {last ? (busy ? t("Wird gestartet …", "Starting …") : t("Fragebogen starten", "Start questionnaire"))
            : revising ? t("Zur Bestätigung", "Back to confirmation") : t("Weiter", "Continue")} <ArrowRight size={16} />
        </button>
      </div>
    </form>
    <aside className="card sheet tp-side" aria-label={t("Überblick", "Overview")}>
      <h3>{t("Ihr Weg zum Fragebogen", "Your questionnaire setup")}</h3>
      <ol>{steps.map((name, index) => <li key={name} aria-current={index === step ? "step" : undefined}>
        <span>{index < step ? <Check size={16} /> : index + 1}</span>{name}
      </li>)}</ol>
      {!last && <FeeSummary terms={terms} />}
      <p>{t("Nach Ihrer Bestätigung öffnen sich die passenden Fragen direkt. Das Prüfteam bewertet Ihre Antworten und Nachweise nach der Einreichung.", "Your tailored questions open as soon as you confirm. The assessment team reviews your answers and evidence after submission.")}</p>
    </aside>
  </div>;
}
