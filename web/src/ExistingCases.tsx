import { InvoiceInbox } from "./Invoices";
import { catalog } from "./catalog";
import { AssessmentHeading, AssessmentList } from "./AssessmentList";
import { caseText } from "./caseText";
import { t } from "./locale";
import { createPortal } from "react-dom";
import React, { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, UserRound } from "lucide-react";
import { api, message, tabId } from "./api";
import { projectLink } from "./shell/project-link";
import type { CaseResult, Membership, Summary, Fee } from "./caseTypes";
import { AssessorCase } from "./AssessorCase";
import {
  CustomerCase,
  CustomerCases,
  personName,
} from "./CustomerCase";

const labels = {
  admin: "Administration",
  senior_assessor: "Senior Assessor",
  consultant: "Junior-Prüfer",
  customer: "Kunde",
};
const selectedCase = () => {
  const id = new URLSearchParams(location.search).get("fall");
  return id && /^3PA-\d{4}-\d{3,6}$/.test(id) ? id : "";
};

function ReturnToList({ onClick, customer = false }: { onClick: () => void; customer?: boolean }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById("case-navigation")), []);
  const button = <button className="btn q" onClick={onClick}>
    <ArrowLeft size={16} /> {customer ? t("Alle Aufträge", "All assessments") : t("Alle Fälle", "All cases")}
  </button>;
  return slot ? createPortal(button, slot) : button;
}

type Workspace = "p" | "c";
type ExistingCasesProps = {
  account: string;
  workspace?: Workspace;
  onWorkspace?: (area: Workspace) => void;
  onAccess?: (canAssess: boolean) => void;
};

export function ExistingCases(props: ExistingCasesProps) {
  return <CaseWorkspace key={JSON.stringify([props.account, props.workspace])} {...props} />;
}

function CaseWorkspace({ account, workspace: area, onWorkspace, onAccess }: ExistingCasesProps) {
  // A preference is not a permission. Restore it only after verifying membership.
  const key = "portal.view." + account;
  const [enrolled, setMemberships] = useState<Membership[]>([]);
  const [expired, setExpired] = useState(false);
  const [terms, setTerms] = useState<{fee:Fee;quoteId:string}|null>(null);
  const [termsError, setTermsError] = useState("");
  const [termsRevision,refreshTerms]=useState(0);
  const memberships = enrolled.filter(m => !area || (area === "c" ? m.role === "customer" :
    ["admin","senior_assessor","consultant"].includes(m.role)));
  const [tenant, setTenant] = useState(""),
    [role, setRole] = useState("");
  const [selected, select] = useState(selectedCase),
    [result, open] = useState<CaseResult | null>(null);
  const [rows, list] = useState<Summary[] | null>(null),
    [queue, inbox] = useState<{ id: string }[]>([]);
  const [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [ready, markReady] = useState(false);
  const [listed, setListed] = useState(
    () => !!area || new URLSearchParams(location.search).get("liste") === "1",
  );
  const ownRoles = memberships.filter((m) => m.tenant_id === tenant);
  const admin = ownRoles.some((m) => m.role === "admin");
  const senior = role
    ? role === "senior_assessor"
    : !admin && ownRoles.some((m) => m.role === "senior_assessor");
  const params = new URLSearchParams();
  if (tenant) params.set("tenant_id", tenant);
  // The company workspace always narrows access to the customer's own cases.
  if (area === "c" && ownRoles.some(m => m.role === "customer"))
    params.set("role", "customer");
  else if (role && admin) params.set("role", role);
  const endpoint = (p: string) =>
    "/api/assessment" + p + "?" + params.toString();

  useEffect(() => {
    let active = true;
    api<Membership[]>(area === "p" ? "/api/assessment/staff-memberships" : "/api/assessment/memberships")
      .then((all) => {
        if (!active) return;
        setMemberships(all);
        onAccess?.(all.some(m => ["admin","senior_assessor","consultant"].includes(m.role)));
        const data = all.filter(m => !area || (m.role === "customer") === (area === "c"));
        const tenants = [...new Set(data.map((m) => m.tenant_id))];
        const previous = sessionStorage.getItem(key) || "";
        const selected = tenants.includes(previous) ? previous : tenants.length === 1 ? tenants[0] : "";
        const allowed = data.filter(m => m.tenant_id === selected);
        const saved = sessionStorage.getItem(key + ".role") || "";
        if (allowed.some(m => m.role === "admin") && allowed.some(m => m.role === saved && m.role !== "admin"))
          setRole(saved);
        setTenant(selected);
      })
      .catch((e) => {
        if (active) {
          setExpired(e.status === 401);
          fail(message(e));
        }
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
    list(null);
    inbox([]);
    open(null);
    const read = async () => {
      if (selected) {
        const data = await api<CaseResult>(endpoint("/cases/" + selected));
        if (active) open(data);
      } else {
        const data = await api<(Summary & { role?: string })[]>(endpoint("/cases"));
        // The API can combine a non-admin's cases across their memberships.
        if (active) list(data.filter(row => !area || !row.role || (row.role === "customer") === (area === "c")));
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
    const query = new URLSearchParams();
    if (area) query.set("bereich", area);
    if (id) query.set("fall", id);
    else query.set("liste", "1");
    history.replaceState(null, "", "?" + query.toString());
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
  const customer =
    ownRoles.some((m) => m.role === "customer") &&
    (!admin || role === "customer");
  const termsPath = customer && tenant && !selected && !!rows && (listed || rows.length!==1)
    ? endpoint("/third-party/terms") : "";
  useEffect(() => {
    let active=true;
    setTerms(null);
    setTermsError("");
    if(termsPath) void api<{fee:Fee;quoteId:string}>(termsPath).then(value=>{
      if(active)setTerms(value);
    }).catch(e=>{if(active)setTermsError(message(e))});
    return ()=>{active=false};
  }, [termsPath, termsRevision]);
  const activeCase = result?.case;
  const customerCase = result?.viewer.case_role === "customer";
  const canOpenWorkspace =
    !!tenant &&
    role !== "customer" &&
    ownRoles.some((m) => m.role !== "customer") &&
    (!selected || (!!result && !customerCase));
  // Customers get one guided page per step, as in docs/design.
  const showList = () => {
    setListed(true);
    go("");
  };
  useEffect(() => {
    if (customer && !selected && !listed && rows?.length === 1) go(rows[0].id);
  }, [customer, selected, listed, rows]);
  useEffect(() => {
    if (!area && ready && tenant && (!selected || result)) {
      onWorkspace?.((result ? customerCase : customer) ? "c" : "p");
    }
  }, [area, ready, tenant, selected, result, customerCase, customer, onWorkspace]);
  if (!ready) return <p className="lbl">{t("Wird geladen …", "Loading …")}</p>;
  if (expired) {
    const target = new URLSearchParams({ wechsel: "1" });
    if (selected) target.set("fall", selected);
    else {
      target.set("bereich", area || (new URLSearchParams(location.search).get("zugang") === "kunde" ? "c" : "p"));
      target.set("liste", "1");
    }
    return <section className="card sheet">
      <p role="alert">{t("Ihre Sitzung ist abgelaufen. Melden Sie sich erneut an, um fortzufahren.", "Your session has expired. Sign in again to continue.")}</p>
      <a className="btn p" href={"/?" + target}>{t("Erneut anmelden", "Sign in again")}</a>
    </section>;
  }
  if (area === "p" && !memberships.length)
    return <section className="card sheet" role="status">
      <h1>{t("Pionierbereich", "Pioneer workspace")}</h1>
      <p>{error || t("Dieser Bereich ist für Ihr Konto nicht verfügbar.", "This area is not available for your account.")}</p>
      <a className="btn p" href={projectLink("/projekte?bereich=pioniere",tabId())}>{t("Projekte finden","Find projects")} <ArrowRight size={16}/></a>
    </section>;
  if (area === "c" && !memberships.length)
    return <section className="card sheet" role="status">
      <AssessmentHeading company={area === "c"} />
      <p>{error || t("Für dieses Konto ist kein Unternehmenszugang freigeschaltet.", "This account does not have access to company assessments.")}</p>
    </section>;
  if (area && selected && result && customerCase !== (area === "c"))
    return <section className="card sheet"><ReturnToList customer={area === "c"} onClick={showList} />
      <p role="status">{t("Dieser Auftrag gehört zu einem anderen Arbeitsbereich.", "This assessment belongs to a different workspace.")}</p>
    </section>;
  if (selected && result && customerCase)
    return (
      <>
        {error && <p role="alert">{error}</p>}
        <ReturnToList customer onClick={showList} />
        <CustomerCase
          key={result.case.id}
          result={result}
          endpoint={endpoint}
          setResult={open}
        />
      </>
    );
  if (
    selected &&
    result &&
    ["senior", "junior", "team"].includes(result.viewer.case_role)
  )
    return (
      <>
        <ReturnToList onClick={() => go("")} />
        <AssessorCase
          key={result.case.id}
          result={result}
          endpoint={endpoint}
          setResult={open}
          workspace={() => void workspace()}
        />
      </>
    );
  if (customer && (selected || !rows || (!listed && rows.length === 1)))
    return error ? (
      <>
        <p role="alert">{error}</p>
        <button
          className="btn"
          onClick={selected ? showList : () => location.reload()}
        >
          {selected ? t("Alle Aufträge", "All assessments") : t("Erneut laden", "Reload")}
        </button>
      </>
    ) : (
      <p className="lbl">{t("Wird geladen …", "Loading …")}</p>
    );
  if (customer && !selected)
    return (
      <>
        <CustomerCases
          error={error || termsError}
          terms={terms}
          rows={rows ?? []}
          busy={busy}
          open={go}
          request={(f) =>
            void act(async () => {
              try {
                const data=await api<{id:string}>(endpoint("/cases"),"POST",f);
                go(data.id);
              } catch(e) {
                if((e as {status?:number}).status===409){
                  refreshTerms(n=>n+1);
                  throw new Error(t("Der Auftrag konnte nicht gestartet werden. Bitte prüfen Sie das aktualisierte Angebot.","Could not start this assessment. Please check the updated terms."));
                }
                throw e;
              }
            })
          }
        />
      </>
    );
  return (
    <>
      {!selected && <AssessmentHeading company={area === "c"} />}
      {admin && !role && !!tenant && !selected && <InvoiceInbox key={tenant} endpoint={endpoint} />}
      {selected && canOpenWorkspace && (
        <div className="progressline">
          <span>{t("Auftrag ·", "Assessment ·")} {selected}</span>
          {canOpenWorkspace && (
            <button
              className="btn q"
              disabled={busy}
              onClick={() => void workspace()}
            >
              {t("Prüfarbeitsplatz öffnen", "Open assessor workspace")} <ArrowRight size={16} />
            </button>
          )}
        </div>
      )}
      {ready && memberships.length > 0 && (
        <div className="assessment-select">
          {new Set(memberships.map((m) => m.tenant_id)).size > 1 && (
            <label>
              {t("Arbeitsbereich", "Workspace")}
              <select
                value={tenant}
                onChange={(e) => {
                  if (area !== "c") {
                    sessionStorage.setItem(key, e.target.value);
                    sessionStorage.removeItem(key + ".role");
                  }
                  setTenant(e.target.value);
                  setRole("");
                }}
              >
                <option value="">{t("Bitte auswählen", "Select")}</option>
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
              {t("Rolle", "Role")}
              <select value={role} onChange={(e) => {
                sessionStorage.setItem(key, tenant);
                sessionStorage.setItem(key + ".role", e.target.value);
                setRole(e.target.value);
              }}>
                <option value="">Administration</option>
                {ownRoles
                  .filter((m) => m.role !== "admin")
                  .map((m) => (
                    <option key={m.role} value={m.role}>
                      {caseText(labels[m.role])}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {selected && (
        <ReturnToList onClick={() => go("")} />
      )}
      {senior && !selected && queue.length > 0 && (
        <section className="card sheet">
          <h2>{t("Offene Anfragen", "Open requests")}</h2>
          {queue.map((c) => (
            <div className="progressline" key={c.id}>
              <span>{c.id}</span>
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const claimed = await api<CaseResult>(
                      endpoint("/cases/" + c.id + "/claim"),
                      "POST",
                      {},
                    );
                    go(c.id);
                    open(claimed);
                  })
                }
              >
                {t("Anfrage übernehmen", "Claim request")} <ArrowRight size={16} />
              </button>
            </div>
          ))}
        </section>
      )}
      {tenant && !selected && (rows
        ? <AssessmentList rows={rows} open={go} />
        : !error && <p className="lbl" role="status">{t("Prüffälle werden geladen …", "Loading cases …")}</p>)}
      {activeCase && result && (
        <>
          <section className="card sheet">
            <span className="eyebrow">{catalog(activeCase.process?.label)}</span>
            <h1>{activeCase.client || activeCase.name || t("Ihr Prüfauftrag", "Your assessment")}</h1>
            {activeCase.process?.waiting_for && (
              <p>{catalog(activeCase.process.waiting_for)}</p>
            )}
            {activeCase.scope && (
              <>
                <h2>{t("Prüfumfang", "Scope")}</h2>
                <p>{activeCase.scope}</p>
              </>
            )}
            {activeCase.exclusions && (
              <p>{t("Ausgeschlossen:", "Excluded")} {activeCase.exclusions}</p>
            )}
            {personName(activeCase.process?.team?.senior) && (
              <p>
                <UserRound size={15} />{" "}
                {personName(activeCase.process?.team?.senior)}
              </p>
            )}
          </section>
        </>
      )}
    </>
  );
}
