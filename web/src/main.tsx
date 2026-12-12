import { Wordmark } from "./Brand";
import { WorkspaceHeader, usePreferences, type Role } from "./shell/WorkspaceHeader";
import { validTab } from "./shell/project-link";
import { t } from "./locale";
import { ExistingCases } from "./ExistingCases";
import { Entry, EntryDetails, Invitation, CustomerScope } from "./Entry";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowRight, RefreshCw } from "lucide-react";
import { Questionnaire } from "./Questionnaire";
import { Report } from "./Report";
import { ReviewPanel } from "./Review";
import { api, message, setActor, newTab, tabId } from "./api";
import type { Identity, CaseView } from "../shared/model";
import "../../docs/design/tokens.css";
import "../../docs/design/components.css";
import "../../docs/design/motion.css";
import "./style.css";
import "./assessment.css";
function App() {
  const [user, identity] = useState<Identity | null>(null),
    [c, set] = useState<CaseView | null>(null),
    [cases, list] = useState<{ id: string; name: string }[]>([]);
  const [existingMode, setExistingMode] = useState(false);
  const [canAssess, setCanAssess] = useState(false);
  const [ready, done] = useState(false), [error, fail] = useState("");
  const prefs = usePreferences();
  const [initial] = useState(() => new URLSearchParams(location.search));
  const workspace = initial.get("bereich") === "c" ? "c" : initial.get("bereich") === "p" ? "p" : undefined;
  const [area, setArea] = useState<Role>(workspace || (initial.get("zugang") === "kunde" ? "c" : "p"));
  useEffect(() => {
    document.title = t("Assessments · XPORTAL", "Assessments · XPORTAL");
  }, [prefs.lang]);
  async function logout() {
    try {
      await api("/api/logout", "POST");
      newTab();
      location.replace("/?wechsel=1");
    } catch (e) { fail(message(e)); }
  }
  async function open(id: string) {
    const next = await api<CaseView>("/api/cases/" + id);
    set(next);
    history.replaceState(null, "", "?fall=" + encodeURIComponent(id));
  }
  async function init() {
    const u = await api<Identity>("/api/me");
    setActor(u.id);
    identity(u);
    if (u.existingCases) {
      // Keep invitations, role links and direct case URLs in assessments.
      if (!initial.has("fall") && !initial.has("liste") && !initial.has("bereich") &&
          !initial.has("zugang") && !initial.has("wechsel") && !initial.has("anmeldung")) {
        location.replace("/projekte?tab=" + encodeURIComponent(tabId()));
      }
      return;
    }
    const found = await api<{ id: string; name: string }[]>("/api/cases");
    list(found);
    const id = new URLSearchParams(location.search).get("fall");
    if (id) await open(id);
    else if (found.length === 1) await open(found[0].id);
  }
  useEffect(() => {
    const selected = validTab(initial.get("tab"));
    if (selected && workspace && initial.has("liste") && !initial.has("from")) {
      // Reopening a link in another tab must not pick up a different account.
      sessionStorage.setItem("portal.tab", selected);
      sessionStorage.setItem("portal.bound", "1");
      const clean = new URL(location.href);
      clean.searchParams.delete("tab");
      history.replaceState(null, "", clean);
    }
    const config = api<{ existingCases: boolean }>("/api/auth/methods")
      .then((v) => setExistingMode(v.existingCases))
      .catch((e) => fail(message(e)));
    if (new URLSearchParams(location.search).get("wechsel") === "1") {
      void config.finally(() => done(true));
      return;
    }
    config
      .then(async () => {
        if (initial.get("from") === "projects") {
          // A project login may differ from the last assessment login in this browser.
          newTab();
          await api("/api/auth/resume", "POST", { tab: tabId() });
          const next = new URL(location.href);
          next.searchParams.delete("from");
          history.replaceState(null, "", next);
          await init();
          return;
        }
        try {
          await init();
        } catch (e) {
          if ((e as { status?: number }).status !== 401 || sessionStorage.getItem("portal.bound")) throw e;
          await api("/api/auth/resume", "POST", { tab: tabId() });
          await init();
        }
      })
      .catch((e) => {
        if (e.status !== 401) fail(message(e));
      })
      .finally(() => done(true));
  }, []);
  useEffect(() => {
    if (!c || !user || (c.status === "draft" && user.role === "customer"))
      return;
    let active = true;
    const id = setInterval(
      () =>
        api<CaseView>("/api/cases/" + c.id)
          .then((v) => {
            if (active)
              set((prev) => (prev && v.revision > prev.revision ? v : prev));
          })
          .catch(() => {}),
      6000,
    );
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [c?.id, c?.status, user?.role]);
  return (
    <div className="xp-shell xp-assessment">
      <WorkspaceHeader logo={<Wordmark/>} role={area} prefs={prefs} surface="assessments"
        name={user?.name} tab={user?.existingCases ? tabId() : null}
        accountOnly={!user?.existingCases} canAssess={canAssess} onLogout={logout}/>
      <main className="xp-content">
        <div id="case-navigation" />
        {error && <p role="alert">{error}</p>}
        {!ready ? (
          <p>{t("Fall wird geladen …", "Loading assessment…")}</p>
        ) : !user &&
          (existingMode ||
            new URLSearchParams(location.search).get("zugang") !==
              "bestand") ? (
          <Entry existingMode={existingMode} />
        ) : !user ? (
          <form
            className="card sheet login"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              fail("");
              try {
                newTab();
                await api("/api/login", "POST", {
                  email: f.get("email"),
                  password: f.get("password"),
                });
                await init();
              } catch (e) {
                fail(message(e));
              }
            }}
          >
            <span className="eyebrow">{t("Kunden- und Prüferzugang", "Company and assessor access")}</span>
            <h1>{t("Anmelden", "Sign in")}</h1>
            <label>
              {t("E-Mail", "Email")}
              <input
                type="email"
                name="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              {t("Passwort", "Password")}
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
              />
            </label>
            <button className="btn p">
              {t("Anmelden", "Sign in")} <ArrowRight />
            </button>
          </form>
        ) : user.existingCases ? (
          <ExistingCases account={user.id} workspace={workspace} onWorkspace={setArea} onAccess={setCanAssess} />
        ) : !c ? (
          <section className="card sheet">
            <h1>{t("Ihre Fälle", "Your cases")}</h1>
            {cases.length ? (
              cases.map((v) => (
                <button
                  className="btn"
                  key={v.id}
                  onClick={() => open(v.id).catch((e) => fail(message(e)))}
                >
                  {v.name}
                  <ArrowRight />
                </button>
              ))
            ) : user.role === "senior" ? (
              <p>{t("Legen Sie einen Prüfauftrag über „Kunden einladen“ an.", "Select “Invite customers” to create an assessment.")}</p>
            ) : (
              <EntryDetails user={user} />
            )}
          </section>
        ) : (
          <>
            {cases.length > 1 && (
              <button
                className="btn q"
                onClick={() => {
                  set(null);
                  history.replaceState(null, "", "/");
                }}
              >
                {t("Alle Fälle", "All cases")}
              </button>
            )}
            {c.status === "released" ? (
              <Report c={c} customer={user.role === "customer"} update={set} />
            ) : user.role === "customer" &&
              c.status === "draft" &&
              !c.scopeConfirmed &&
              !Object.keys(c.answers).length ? (
              <CustomerScope c={c} update={set} />
            ) : user.role === "customer" &&
              c.status === "draft" &&
              c.chain.customerKey &&
              !c.chain.funding ? (
              <section className="card sheet">
                <h1>{t("Einzahlung ausstehend", "Awaiting payment")}</h1>
                <p>
                  {t("Sobald die vereinbarten 5 tADA auf Preprod bestätigt sind, öffnet sich der Fragebogen.", "The questionnaire opens once the agreed 5 tADA are confirmed on Preprod.")}
                </p>
                <button
                  className="btn"
                  onClick={() => open(c.id).catch((e) => fail(message(e)))}
                >
                  {t("Stand aktualisieren", "Refresh")}
                </button>
              </section>
            ) : user.role === "customer" && c.status === "draft" ? (
              <Questionnaire key={c.id} c={c} update={set} />
            ) : user.role === "senior" && c.status === "submitted" ? (
              <ReviewPanel c={c} update={set} />
            ) : (
              <section className="card sheet waiting">
                <span className="eyebrow">{c.name}</span>
                <h1>
                  {c.status === "submitted"
                    ? t("Antworten eingereicht", "Answers submitted")
                    : t("Wartet auf den Kunden", "Waiting for the customer")}
                </h1>
                <p>
                  {c.status === "submitted"
                    ? c.senior +
                      t(" prüft Ihre Angaben. Nach der Freigabe können Sie hier den Bericht herunterladen.", " is reviewing your answers. You can download the report here once it is released.")
                    : t("Sobald der Kunde den Fragebogen einreicht, können Sie die Antworten bewerten.", "You can review the responses as soon as the customer submits the questionnaire.")}
                </p>
                <button
                  className="btn"
                  onClick={() => open(c.id).catch((e) => fail(message(e)))}
                >
                  <RefreshCw />
                  {t("Stand aktualisieren", "Refresh")}
                </button>
              </section>
            )}
          </>
        )}
        {!user?.existingCases && user?.role === "senior" && <Invitation />}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
