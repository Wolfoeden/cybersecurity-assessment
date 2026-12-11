import React, { useEffect, useState } from "react";
import { api, message, newTab, tabId } from "./api";
import type { Identity, CaseView } from "../shared/model";
const providers = [
  {
    id: "google",
    name: "Google",
    icon: (
      <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
        <path
          fill="#FFC107"
          d="M43.611
20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961
3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955
20-20c0-1.341-.138-2.65-.389-3.917z"
        ></path>
        <path
          fill="#FF3D00"
          d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12
24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306
14.691z"
        ></path>
        <path
          fill="#4CAF50"
          d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0124
36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"
        ></path>
        <path
          fill="#1976D2"
          d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 01-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44
24c0-1.341-.138-2.65-.389-3.917z"
        ></path>
      </svg>
    ),
  },
  {
    id: "linkedin_oidc",
    name: "LinkedIn",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          fill="#0A66C2"
          d="M20.447
20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136
2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337
7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792
0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222
0h.003z"
        ></path>
      </svg>
    ),
  },
  {
    id: "github",
    name: "GitHub",
    icon: (
      <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
        <path
          fill="currentColor"
          d="M8
0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38
0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58
1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95
0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04
2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01
1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
        ></path>
      </svg>
    ),
  },
];
export function Entry() {
  const query = new URLSearchParams(location.search);
  const caseId = query.get("fall");
  const customer = !!caseId || query.get("zugang") === "kunde";
  const [email, setEmail] = useState(""),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false);
  const [error, setError] = useState(
    query.has("anmeldung")
      ? "Die Anmeldung ist abgelaufen oder wurde abgebrochen. Bitte starten Sie sie erneut."
      : "",
  );
  async function start(provider: string) {
    setError("");
    setSent(false);
    setBusy(true);
    newTab();
    try {
      const data = await api<{ url: string | null }>(
        "/api/auth/start",
        "POST",
        {
          provider,
          email: provider === "email" ? email.trim() : undefined,
          journey: customer ? "customer" : "pioneer",
          caseId,
          tab: tabId(),
        },
      );
      if (data.url) location.assign(data.url);
      else setSent(true);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const steps = customer
    ? [
        ["Anmelden", "mit deiner eingeladenen E-Mail-Adresse"],
        ["Umfang prüfen", "Prüfauftrag und Prüfer ansehen"],
        ["Fragen beantworten", "Nachweise ergänzen und einreichen"],
      ]
    : [
        ["Anmelden", "mit einem Konto, das du schon hast"],
        ["Profil prüfen", "vorbefüllt, du entscheidest, was sichtbar ist"],
        ["Lizenz", "und deine eigenen Kunden prüfen"],
      ];
  return (
    <div className="entry">
      <section className="entry-intro">
        <b className="wordmark">XPORTAL</b>
        <div>
          <span className="eyebrow">
            {customer
              ? "Kunden · Cybersecurity Assessment"
              : "Pioniere · Cybersecurity Assessment"}
          </span>
          <h1>
            {customer
              ? "Dein Prüfauftrag. Von der ersten Frage bis zum Bericht."
              : "Prüf mit. Im echten Fall, mit klarer Rolle."}
          </h1>
          <p>
            {customer
              ? "Öffne deinen Auftrag mit der E-Mail-Adresse, an die deine Einladung ging."
              : "Leg dein Profil an, hol dir die Lizenz und prüf deine eigenen Kunden im selben Werkzeug wie das Prüfteam."}
          </p>
        </div>
        <ol>
          {steps.map(([title, text], i) => (
            <li key={title}>
              <span>{i + 1}</span>
              <strong>{title}</strong>
              <small>{text}</small>
            </li>
          ))}
        </ol>
      </section>
      <section className="entry-access">
        <div className="card entry-card">
          <h2>{customer ? "Zum Prüfauftrag" : "Anmelden"}</h2>
          <p>
            Kein Passwort. Neu hier? Dein Konto entsteht bei der ersten
            Anmeldung.
          </p>
          {providers.map((v) => (
            <button
              key={v.id}
              className="btn"
              disabled={busy}
              onClick={() => void start(v.id)}
            >
              {v.icon}Mit {v.name} anmelden
            </button>
          ))}
          <div className="email-divider">oder per E-Mail</div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void start("email");
            }}
          >
            <label htmlFor="entry-email">E-Mail-Adresse</label>
            <div>
              <input
                id="entry-email"
                type="email"
                autoComplete="email"
                placeholder="name@beispiel.de"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <button className="btn p" disabled={busy}>
                Link senden
              </button>
            </div>
          </form>
          {sent && (
            <p role="status">
              Bitte öffne den Anmeldelink aus deiner E-Mail in diesem Browser.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <footer>
            {customer ? (
              <a href="/">Als Pionier anmelden</a>
            ) : (
              <>
                Du willst prüfen lassen?{" "}
                <a href="/?zugang=kunde">Prüfauftrag anfragen</a>
              </>
            )}
          </footer>
        </div>
      </section>
    </div>
  );
}
export function EntryDetails({ user }: { user: Identity }) {
  const [details, set] = useState(""),
    [saved, stored] = useState(""),
    [error, fail] = useState(""),
    [loaded, ready] = useState(false);
  useEffect(() => {
    api<{ details: string }>("/api/entry/details")
      .then((v) => {
        set(v.details);
        stored(v.details);
        ready(true);
      })
      .catch((e) => fail(message(e)));
  }, []);
  const pioneer = user.role === "pioneer";
  return (
    <section className="card sheet">
      <span className="eyebrow">{user.name}</span>
      <h1>{pioneer ? "Dein Pionierprofil" : "Prüfauftrag anfragen"}</h1>
      <p>
        {pioneer
          ? "Beschreibe deine Erfahrung für die fachliche Prüfung."
          : "Beschreiben Sie das Unternehmen und was geprüft werden soll. Bei einer bestehenden Einladung öffnen Sie den Link mit der eingeladenen Adresse."}
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const v = await api<{ details: string }>(
              "/api/entry/details",
              "PUT",
              { details },
            );
            stored(v.details);
            fail("");
          } catch (e) {
            fail(message(e));
          }
        }}
      >
        <label>
          {pioneer ? "Beruflicher Hintergrund" : "Unternehmen und Prüfziel"}
          <textarea
            required
            minLength={2}
            maxLength={2000}
            value={details}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <button className="btn p" disabled={!loaded || details === saved}>
          {pioneer ? "Profil speichern" : "Anfrage speichern"}
        </button>
      </form>
      {saved && saved === details && <p role="status">Gespeichert.</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export function Invitation() {
  const [email, set] = useState(""),
    [name, describe] = useState(""),
    [url, created] = useState(""),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  return (
    <details className="card sheet">
      <summary>Kunden einladen</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          lock(true);
          created("");
          fail("");
          try {
            const v = await api<{ id: string }>("/api/invitations", "POST", {
              email,
              name,
            });
            created(location.origin + "/?fall=" + v.id);
          } catch (e) {
            fail(message(e));
          } finally {
            lock(false);
          }
        }}
      >
        <label>
          Prüfauftrag
          <input
            required
            minLength={2}
            maxLength={160}
            value={name}
            onChange={(e) => describe(e.target.value)}
          />
        </label>
        <label>
          E-Mail des Kunden
          <input
            required
            type="email"
            value={email}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <button className="btn" disabled={busy}>
          Einladungslink erstellen
        </button>
      </form>
      {url && (
        <label>
          Link an den Kunden weitergeben
          <input readOnly value={url} onFocus={(e) => e.target.select()} />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
export function CustomerScope({
  c,
  update,
}: {
  c: CaseView;
  update: (v: CaseView) => void;
}) {
  const [busy, lock] = useState(false),
    [error, fail] = useState("");
  return (
    <section className="card sheet">
      <span className="eyebrow">Prüfauftrag · {c.name}</span>
      <h1>Ihr Prüfumfang</h1>
      <p>{c.profile.scope}</p>
      <p>Prüfer: {c.senior}</p>
      <ul>
        {c.profile.questions.map((q) => (
          <li key={q.id}>{q.topic}</li>
        ))}
      </ul>
      <p>Ergebnis: Preassessment-Bericht als PDF.</p>
      <button
        className="btn p"
        disabled={busy}
        onClick={async () => {
          lock(true);
          try {
            update(
              await api<CaseView>("/api/cases/" + c.id + "/scope", "POST", {
                revision: c.revision,
              }),
            );
          } catch (e) {
            fail(message(e));
          } finally {
            lock(false);
          }
        }}
      >
        Prüfumfang bestätigen
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
