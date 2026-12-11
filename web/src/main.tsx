import { Brand } from "./Brand";
import { ExistingCases } from "./ExistingCases";
import { Entry, EntryDetails, Invitation, CustomerScope } from "./Entry";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  LogOut,
  Monitor,
  CircleUserRound,
  Moon,
  RefreshCw,
  Sun,
} from "lucide-react";
import { Questionnaire } from "./Questionnaire";
import { Report } from "./Report";
import { ReviewPanel } from "./Review";
import { api, message, setActor, newTab, tabId } from "./api";
import type { Identity, CaseView } from "../shared/model";
import "../../docs/design/tokens.css";
import "../../docs/design/components.css";
import "../../docs/design/motion.css";
import "./style.css";
function App() {
  const [user, identity] = useState<Identity | null>(null),
    [c, set] = useState<CaseView | null>(null),
    [cases, list] = useState<{ id: string; name: string }[]>([]);
  const [existingMode, setExistingMode] = useState(false);
  const [ready, done] = useState(false),
    [error, fail] = useState(""),
    [theme, setTheme] = useState(
      localStorage.getItem("portal-theme") || "system",
    );
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("portal-theme", theme);
  }, [theme]);
  async function open(id: string) {
    const next = await api<CaseView>("/api/cases/" + id);
    set(next);
    history.replaceState(null, "", "?fall=" + encodeURIComponent(id));
  }
  async function init() {
    const u = await api<Identity>("/api/me");
    setActor(u.id);
    identity(u);
    if (u.existingCases) return;
    const found = await api<{ id: string; name: string }[]>("/api/cases");
    list(found);
    const id = new URLSearchParams(location.search).get("fall");
    if (id) await open(id);
    else if (found.length === 1) await open(found[0].id);
  }
  useEffect(() => {
    const config = api<{ existingCases: boolean }>("/api/auth/methods")
      .then((v) => setExistingMode(v.existingCases))
      .catch((e) => fail(message(e)));
    if (new URLSearchParams(location.search).get("wechsel") === "1") {
      void config.finally(() => done(true));
      return;
    }
    config
      .then(async () => {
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
    <div className="app">
      <header className="card bar">
        <Brand />
        <span className="sep" />
        <span className="barname">Assessment</span>
        <span className="spacer" />
        <div id="case-navigation" />
        <details className="account-menu" onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.open = false;
        }} onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
        }}>
          <summary aria-label="Profil und Einstellungen" title="Profil und Einstellungen">
            <CircleUserRound size={20} />
            <span>{user?.name || "Einstellungen"}</span>
          </summary>
          <div className="card account-panel">
            {user && <strong>{user.name}</strong>}
            <span className="lbl">Darstellung</span>
        <div className="themes" aria-label="Darstellung">
          {[Monitor, Sun, Moon].map((Icon, i) => {
            const t = ["system", "light", "dark"][i],
              l = ["Grün", "Hell", "Dunkel"][i];
            return (
              <button
                key={t}
                title={l}
                aria-label={l}
                aria-pressed={theme === t}
                onClick={() => setTheme(t)}
              >
                <Icon size={16} /> {l}
              </button>
            );
          })}
        </div>
            {user && <a href="/?wechsel=1" target="_blank" rel="noopener noreferrer">
              Anderes Konto in neuem Tab öffnen
            </a>}
            {user && user.existingCases && <>
              <a href="/projekte?bereich=profil">Mein Profil</a>
              <a href="/projekte">Projekte</a>
            </>}
            {user && (
            <button
              className="btn q"
              title="Abmelden"
              aria-label="Abmelden"
              onClick={async () => {
                try {
                  await api("/api/logout", "POST");
                  newTab();
                  location.replace("/?wechsel=1");
                } catch (e) {
                  fail(message(e));
                }
              }}
            >
              <LogOut size={16} /> Abmelden
            </button>
            )}
          </div>
        </details>
      </header>
      <main>
        {error && <p role="alert">{error}</p>}
        {!ready ? (
          <p>Fall wird geladen …</p>
        ) : !user &&
          (existingMode ||
            new URLSearchParams(location.search).get("zugang") !==
              "bestand") ? (
          <Entry />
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
            <span className="eyebrow">Kunden- und Prüferzugang</span>
            <h1>Anmelden</h1>
            <label>
              E-Mail
              <input
                type="email"
                name="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              Passwort
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
              />
            </label>
            <button className="btn p">
              Anmelden <ArrowRight />
            </button>
          </form>
        ) : user.existingCases ? (
          <ExistingCases account={user.id} />
        ) : !c ? (
          <section className="card sheet">
            <h1>Ihre Fälle</h1>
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
              <p>Legen Sie einen Prüfauftrag über „Kunden einladen“ an.</p>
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
                Alle Fälle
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
                <h1>Einzahlung ausstehend</h1>
                <p>
                  Sobald die vereinbarten 5 tADA auf Preprod bestätigt sind,
                  öffnet sich der Fragebogen.
                </p>
                <button
                  className="btn"
                  onClick={() => open(c.id).catch((e) => fail(message(e)))}
                >
                  Stand aktualisieren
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
                    ? "Antworten eingereicht"
                    : "Wartet auf den Kunden"}
                </h1>
                <p>
                  {c.status === "submitted"
                    ? c.senior +
                      " prüft Ihre Angaben. Nach der Freigabe können Sie hier den Bericht herunterladen."
                    : "Sobald der Kunde den Fragebogen einreicht, können Sie die Antworten bewerten."}
                </p>
                <button
                  className="btn"
                  onClick={() => open(c.id).catch((e) => fail(message(e)))}
                >
                  <RefreshCw />
                  Stand aktualisieren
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
