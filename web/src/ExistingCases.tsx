import { createPortal } from "react-dom";
import React, { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, UserRound } from "lucide-react";
import { api, message } from "./api";
import type { CaseResult, Membership, Summary } from "./caseTypes";
import { AssessorCase } from "./AssessorCase";
import {
  CustomerCase,
  CustomerCases,
  personName,
  withRevision,
} from "./CustomerCase";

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

function ReturnToList({ onClick, customer = false }: { onClick: () => void; customer?: boolean }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById("case-navigation")), []);
  const button = <button className="btn q" onClick={onClick}>
    <ArrowLeft size={16} /> {customer ? "Alle Aufträge" : "Alle Fälle"}
  </button>;
  return slot ? createPortal(button, slot) : button;
}

export function ExistingCases({ account }: { account: string }) {
  // A preference is not a permission. Restore it only after verifying membership.
  const key = "portal.view." + account;
  const [memberships, setMemberships] = useState<Membership[]>([]);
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
    () => new URLSearchParams(location.search).get("liste") === "1",
  );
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
        const previous = sessionStorage.getItem(key) || "";
        const selected = tenants.includes(previous) ? previous : tenants.length === 1 ? tenants[0] : "";
        const allowed = data.filter(m => m.tenant_id === selected);
        const saved = sessionStorage.getItem(key + ".role") || "";
        if (allowed.some(m => m.role === "admin") && allowed.some(m => m.role === saved && m.role !== "admin"))
          setRole(saved);
        setTenant(selected);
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
    list(null);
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
  // Customers get one guided page per step, as in docs/design.
  const showList = () => {
    setListed(true);
    go("");
  };
  useEffect(() => {
    if (customer && !selected && !listed && rows?.length === 1) go(rows[0].id);
  }, [customer, selected, listed, rows]);
  if (!ready) return <p className="lbl">Wird geladen …</p>;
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
          {selected ? "Alle Aufträge" : "Erneut laden"}
        </button>
      </>
    ) : (
      <p className="lbl">Wird geladen …</p>
    );
  if (customer && !selected)
    return (
      <>
        {error && <p role="alert">{error}</p>}
        <ReturnToList customer onClick={showList} />
        <CustomerCases
          rows={rows ?? []}
          busy={busy}
          open={go}
          request={(f) =>
            void act(async () => {
              const data = await api<{ id: string }>(
                endpoint("/cases"),
                "POST",
                {
                  client: f.company,
                  intake: {
                    version: 3,
                    goals: [f.goal],
                    objective_note: f.note,
                  },
                },
              );
              go(data.id);
            })
          }
        />
      </>
    );
  return (
    <>
      {selected && canOpenWorkspace && (
        <div className="progressline">
          <span>Auftrag · {selected}</span>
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
      )}
      {ready && memberships.length > 0 && (
        <div className="assessment-select">
          {new Set(memberships.map((m) => m.tenant_id)).size > 1 && (
            <label>
              Arbeitsbereich
              <select
                value={tenant}
                onChange={(e) => {
                  sessionStorage.setItem(key, e.target.value);
                  sessionStorage.removeItem(key + ".role");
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
        <ReturnToList onClick={() => go("")} />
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
                Anfrage übernehmen <ArrowRight size={16} />
              </button>
            </div>
          ))}
        </section>
      )}
      {tenant && !selected && (
        <section className="card sheet">
          <h1>{customer ? "Ihre Aufträge" : "Prüffälle"}</h1>
          {!rows?.length && (
            <p>Für diese Ansicht sind keine Aufträge vorhanden.</p>
          )}
          <ul className="case-list">
            {(rows ?? []).map((c) => (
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
