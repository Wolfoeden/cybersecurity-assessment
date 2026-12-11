import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowLeft,
  Bookmark,
  Check,
  Pause,
  Paperclip,
  FileText,
  CheckCircle2,
} from "lucide-react";
import {
  emptyAnswer,
  options,
  type Answer,
  type CaseView,
} from "../shared/model";
import { api, message } from "./api";
export interface QuestionnairePersistence {
  save: (c: CaseView, question: string, value: Answer) => Promise<CaseView>;
  submit: (c: CaseView) => Promise<CaseView>;
  attach?: (c: CaseView, question: string, file: File) => Promise<CaseView>;
  choices?: readonly string[];
}
type Page = "welcome" | "question" | "summary" | "pause";
export function Questionnaire({
  c,
  update,
  persistence,
  onExit,
}: {
  c: CaseView;
  update: (v: CaseView) => void;
  persistence?: QuestionnairePersistence;
  onExit?: () => void;
}) {
  const questions = c.profile.questions;
  const firstOpen = questions.findIndex((q) => !c.answers[q.id]?.choice);
  const [index, pos] = useState(Math.max(firstOpen, 0)),
    [page, show] = useState<Page>("welcome");
  const [draft, setDraft] = useState<Answer>(
    c.answers[questions[index].id] || emptyAnswer(),
  );
  const [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [busy, lock] = useState(false);
  const model = useRef(c),
    current = useRef(draft),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    queue = useRef(Promise.resolve()),
    sequence = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (
      !status ||
      status === "Gespeichert" ||
      status === "Nachweis gespeichert"
    )
      return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);
  const q = questions[index],
    answered = questions.filter((q) => c.answers[q.id]?.choice).length;
  function save(key: string, value: Answer) {
    const n = ++sequence.current;
    const task = queue.current.then(async () => {
      const before = model.current;
      if (
        JSON.stringify(before.answers[key] || emptyAnswer()) !==
        JSON.stringify(value)
      ) {
        const after = persistence
          ? await persistence.save(before, key, value)
          : await api<CaseView>("/api/cases/" + c.id + "/answer", "PUT", {
              revision: before.revision,
              key,
              answer: value,
            });
        model.current = after;
        update(after);
      }
      if (n === sequence.current) {
        setStatus("Gespeichert");
        setError("");
      }
    });
    queue.current = task.catch((e) => {
      setStatus("Speichern fehlgeschlagen");
      setError(message(e));
    });
    return task;
  }
  function edit(value: Answer) {
    current.current = value;
    setDraft(value);
    setStatus("Wird gespeichert …");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void save(q.id, value).catch(() => {});
    }, 350);
  }
  function move(next: number) {
    pos(next);
    const a = model.current.answers[questions[next].id] || emptyAnswer();
    current.current = a;
    setDraft(a);
    show("question");
  }
  async function act(next: () => void | Promise<void>) {
    lock(true);
    setError("");
    clearTimeout(timer.current);
    try {
      if (page === "question") await save(q.id, current.current);
      await next();
    } catch (e) {
      setError(message(e));
    } finally {
      lock(false);
    }
  }
  async function attach(file?: File) {
    if (!file) return;
    if (persistence?.attach) {
      await act(async () => {
        const next = await persistence.attach!(model.current, q.id, file);
        model.current = next;
        current.current = next.answers[q.id] || emptyAnswer();
        setDraft(current.current);
        update(next);
        setStatus("Nachweis gespeichert");
      });
      return;
    }
    if (file.size > 8000 || !file.name.toLowerCase().endsWith(".txt")) {
      setError("Bitte eine TXT-Datei bis 8 KB wählen.");
      return;
    }
    const text = await file.text();
    if (!text.trim() || text.includes("\0")) {
      setError("Bitte einen lesbaren Textnachweis wählen.");
      return;
    }
    edit({ ...current.current, evidence: { name: file.name, text } });
    setError("");
  }
  const resume = () => move(firstOpen < 0 ? questions.length - 1 : firstOpen);
  return (
    <>
      {onExit && (
        <button
          className="btn q"
          disabled={busy}
          onClick={() => void act(onExit)}
        >
          <ArrowLeft size={16} /> Zum Auftrag
        </button>
      )}
      <div className="progressline">
        <span>Fragebogen · {c.profile.scope}</span>
        <span>
          {answered} von {questions.length} beantwortet
        </span>
      </div>
      <div className="bars">
        {questions.map((v, i) => (
          <i
            key={v.id}
            className={
              c.answers[v.id]?.choice
                ? "done"
                : page === "question" && i === index
                  ? "active"
                  : ""
            }
          />
        ))}
      </div>
      <div className="columns">
        <section className="card stage sheet">
          {page === "welcome" || page === "pause" ? (
            <>
              <span className="eyebrow">{c.profile.version}</span>
              <h1>
                {page === "pause"
                  ? "Zwischenstand gespeichert"
                  : Object.keys(c.answers).length
                    ? "Willkommen zurück."
                    : "Eine Frage nach der anderen."}
              </h1>
              <p>
                {page === "pause"
                  ? "Ihre Angaben sind im Fall gespeichert. Sie können das Fenster schließen und sich später erneut anmelden."
                  : "Beantworten Sie die Fragen Ihres Prüfauftrags. Zu jeder Antwort können Sie einen Nachweis anfügen."}
              </p>
              <div className="pillrow">
                {[...new Set(questions.map((q) => q.topic))].map((topic) => (
                  <span className="chip mute" key={topic}>
                    {topic}
                  </span>
                ))}
              </div>
              <div className="actions">
                <button className="btn p" onClick={resume}>
                  {Object.keys(c.answers).length ? "Fortsetzen" : "Los geht’s"}
                  <ArrowRight />
                </button>
              </div>
            </>
          ) : page === "summary" ? (
            <>
              <span className="eyebrow">Fragebogen · Abschluss</span>
              <h1>Ihre Antworten prüfen</h1>
              {questions.map((v, i) => (
                <div className="summaryrow" key={v.id}>
                  <div>
                    <strong>{v.topic}</strong>
                    <p>
                      {c.answers[v.id]?.choice || "Offen"} ·{" "}
                      {c.answers[v.id]?.evidence?.name ||
                        "Kein Nachweis angefügt"}
                    </p>
                  </div>
                  <button className="btn q" onClick={() => move(i)}>
                    Bearbeiten
                  </button>
                </div>
              ))}
              <div className="actions">
                <button
                  className="btn p"
                  disabled={busy || answered !== questions.length}
                  onClick={() =>
                    act(async () =>
                      update(
                        persistence
                          ? await persistence.submit(model.current)
                          : await api(
                              "/api/cases/" + c.id + "/submit",
                              "POST",
                              {
                                revision: model.current.revision,
                              },
                            ),
                      ),
                    )
                  }
                >
                  Antworten einreichen <ArrowRight />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="pillrow">
                <span className="chip mute">
                  Frage {index + 1} von {questions.length}
                </span>
                <span className="chip mute">{q.topic}</span>
                {!persistence && (
                  <button
                    aria-pressed={draft.marked}
                    className="btn q small"
                    onClick={() => edit({ ...draft, marked: !draft.marked })}
                  >
                    <Bookmark fill={draft.marked ? "currentColor" : "none"} />
                    {draft.marked ? "Gemerkt" : "Merken"}
                  </button>
                )}
              </div>
              <h1 className="question">{q.title}</h1>
              <fieldset disabled={busy}>
                <legend className="sr">Antwort wählen</legend>
                {(persistence?.choices ?? options).map((s, i) => (
                  <button
                    type="button"
                    aria-pressed={s === draft.choice}
                    className={"opt " + (s === draft.choice ? "sel" : "")}
                    key={s}
                    onClick={() => edit({ ...draft, choice: s })}
                  >
                    <span className="key">{String.fromCharCode(65 + i)}</span>
                    {s}
                    {s === draft.choice && <Check className="end" />}
                  </button>
                ))}
                <label className="field">
                  Erläuterung{" "}
                  <textarea
                    maxLength={persistence ? 1600 : 2000}
                    value={draft.note}
                    onChange={(e) => edit({ ...draft, note: e.target.value })}
                  />
                </label>
              </fieldset>
              <div className="actions split">
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    act(() => (index ? move(index - 1) : show("welcome")))
                  }
                >
                  <ArrowLeft />
                  Zurück
                </button>
                <button
                  className="btn p"
                  disabled={busy || !draft.choice}
                  onClick={() =>
                    act(() =>
                      index + 1 < questions.length
                        ? move(index + 1)
                        : show("summary"),
                    )
                  }
                >
                  Weiter <ArrowRight />
                </button>
              </div>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
        <aside className="card sheet side">
          {page === "question" ? (
            <>
              <div className="split">
                <h2>Nachweis</h2>
                <span className="chip mute">
                  {draft.evidence ? "Angefügt" : "Optional"}
                </span>
              </div>
              {q.example && (
                <div className="example">
                  <span className="lbl">
                    Beispiel · so sieht ein guter Nachweis aus
                  </span>
                  <FileText size={38} />
                  <strong>{q.example}</strong>
                </div>
              )}
              {q.source && <p className="lbl">{q.source}</p>}
              {q.points.length > 0 && (
                <>
                  <h3>Darauf achten wir</h3>
                  <ol>
                    {q.points.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ol>
                </>
              )}
              <label className={"drop " + (draft.evidence ? "on" : "")}>
                <Paperclip />
                <span>
                  {draft.evidence?.name || "Nachweis anfügen"}
                  <small>
                    {persistence?.attach
                      ? "PDF, DOCX oder TXT · bis 10 MB"
                      : "TXT · bis 8 KB"}
                  </small>
                </span>
                <input
                  aria-label="Nachweis anfügen"
                  type="file"
                  accept={
                    persistence?.attach ? ".pdf,.docx,.txt" : ".txt,text/plain"
                  }
                  disabled={busy}
                  onChange={(e) => {
                    void attach(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              {!persistence && draft.evidence && (
                <button
                  className="btn q"
                  disabled={busy}
                  onClick={() => edit({ ...draft, evidence: null })}
                >
                  Nachweis entfernen
                </button>
              )}
              <div className="foot">
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => act(() => show("pause"))}
                >
                  <Pause />
                  Später fortsetzen
                </button>
                <span role="status">{status}</span>
              </div>
            </>
          ) : (
            <>
              <h2>Ihr Prüfprofil</h2>
              <p>{c.profile.scope}</p>
              <div className="sec">
                <h3>Ihre Themen</h3>
                {[...new Set(questions.map((q) => q.topic))].map((topic) => (
                  <div className="topic" key={topic}>
                    <CheckCircle2 />
                    {topic}
                  </div>
                ))}
              </div>
              <div className="sec">
                <h3>Wer übernimmt danach?</h3>
                <p>
                  {c.senior} prüft Ihre eingereichten Angaben und gibt den
                  Bericht frei.
                </p>
              </div>
            </>
          )}
        </aside>
      </div>
    </>
  );
}
