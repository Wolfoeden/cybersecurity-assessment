import { catalog } from "./catalog";
import { caseText } from "./caseText";
import { t } from "./locale";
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
  type Question,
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
export interface QuestionnaireConsent {
  title: string;
  text: string;
  accept: () => Promise<void>;
}
const notApplicable = "Nicht anwendbar";
const unknown = "Unbekannt";
function relevant(c:CaseView, edited?:{id:string;value:Answer}) {
  return c.profile.questions.filter(q=>{
    const rule=q.condition;
    if(!rule)return true;
    const source=c.profile.questions.find(v=>v.id===rule.question_id);
    const answer=edited && edited.id===rule.question_id ? edited.value : c.answers[rule.question_id];
    const value=answer?.choice;
    if(!value)return false;
    const key=source?.options?.find(o=>o.label===value)?.key;
    return rule.any_of.includes(value) || (!!key && rule.any_of.includes(key));
  });
}
function answeredQuestion(q:Question,answer?:Answer) {
  return !!answer?.choice && !(q.options?.length && answer.choice===notApplicable && (answer.note||"").trim().length<8);
}
function pick(q:Question, previous:string, label:string){
  if(q.type!=="MULTI_CHOICE" || !q.options?.length || [notApplicable,unknown].includes(label))return label;
  const exclusive=q.code==="A6.2.3" ? q.options.find(o=>o.key==="3")?.label : undefined;
  const selected=new Set(previous.split(" | "));
  if(exclusive===label)return label;
  if(exclusive)selected.delete(exclusive);
  if(selected.has(label))selected.delete(label);else selected.add(label);
  return q.options.filter(o=>selected.has(o.label)).map(o=>o.label).join(" | ");
}

export function Questionnaire({
  startAtQuestion = false, c,
  update,
  persistence,
  consent,
}: {
  startAtQuestion?: boolean;
  c: CaseView;
  update: (v: CaseView) => void;
  persistence?: QuestionnairePersistence;
  consent?: QuestionnaireConsent;
}) {
  const savedQuestions = relevant(c);
  const firstOpen = savedQuestions.findIndex(q=>!answeredQuestion(q,c.answers[q.id]));
  const [index, pos] = useState(Math.max(firstOpen, 0)),
    [page, show] = useState<Page>(startAtQuestion && !consent ? "question" : "welcome");
  const [draft, setDraft] = useState<Answer>(
    c.answers[savedQuestions[index].id] || emptyAnswer(),
  );
  const [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [busy, lock] = useState(false),
    [agreed, agree] = useState(false);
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
  const q=savedQuestions[index] ?? savedQuestions[0];
  const questions=page==="question" ? relevant(c,{id:q.id,value:draft}) : savedQuestions;
  const complete=(v:Question)=>answeredQuestion(v,c.answers[v.id]);
  const answered=questions.filter(complete).length;
  const custom=q?.options?.length ? [...q.options.map(o=>o.label),unknown,notApplicable] : null;
  const selected=draft.choice.split(" | ");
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
    if(q.options?.length && value.choice===notApplicable && !answeredQuestion(q,value)){
      setStatus(t("Begründung fehlt","Explanation required"));
      return;
    }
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
      setError(t("Bitte eine TXT-Datei bis 8 KB wählen.", "Select a TXT file up to 8 KB."));
      return;
    }
    const text = await file.text();
    if (!text.trim() || text.includes("\0")) {
      setError(t("Bitte einen lesbaren Textnachweis wählen.", "Select a readable text file."));
      return;
    }
    edit({ ...current.current, evidence: { name: file.name, text } });
    setError("");
  }
  const resume = () => move(firstOpen < 0 ? questions.length - 1 : firstOpen);
  const start = () =>
    void act(async () => {
      if (consent && page === "welcome") await consent.accept();
      resume();
    });
  const topics = [...new Set(questions.map((v) => v.topic))];
  const open = questions.length - answered;
  return (
    <>
      <div className="progressline">
        <span className="ink">
          {page === "question"
            ? catalog(q.topic)
            : page === "summary"
              ? t("Abschluss", "Finish")
              : t("Fragebogen", "Questionnaire")}
        </span>
        <span>
          {page === "question"
            ? t("Frage ", "Question ") + (index + 1) + t(" von ", " of ") + questions.length
            : answered + t(" von ", " of ") + questions.length + t(" beantwortet", " answered")}
        </span>
      </div>
      <div className="bars" aria-hidden="true">
        {topics.map((topic) => {
          const set = questions.filter((v) => v.topic === topic);
          const done = set.filter(complete).length;
          const here = page === "question" && q.topic === topic;
          return (
            <i
              key={topic}
              title={catalog(topic)}
              className={here ? "active" : ""}
              style={{
                flexGrow: set.length,
                ["--fill" as string]: done / set.length,
              }}
            />
          );
        })}
      </div>
      <div className="columns">
        <section className="card stage sheet">
          {page === "welcome" || page === "pause" ? (
            <>
              <span className="eyebrow">{c.name}</span>
              <h1>
                {page === "pause"
                  ? t("Zwischenstand gespeichert", "Progress saved")
                  : Object.keys(c.answers).length
                    ? t("Willkommen zurück.", "Welcome back.")
                    : t("Eine Frage nach der anderen.", "One question at a time.")}
              </h1>
              <p>
                {page === "pause"
                  ? t("Ihre Angaben sind im Fall gespeichert. Sie können das Fenster schließen und sich später erneut anmelden.", "Your answers are saved in the case. You can close this window and sign in again later.")
                  : t("Sie können jederzeit zurückgehen und Antworten ändern. Alles wird automatisch gespeichert.", "You can go back and change your answers at any time. Changes are saved automatically.")}
              </p>
              <div className="actions column">
                {consent && page === "welcome" && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => agree(e.target.checked)}
                    />
                    <span>
                      <strong>{consent.title}</strong>
                      <small>{consent.text}</small>
                    </span>
                  </label>
                )}
                <button
                  className="btn p big"
                  disabled={
                    busy || (!!consent && page === "welcome" && !agreed)
                  }
                  onClick={start}
                >
                  {Object.keys(c.answers).length ? t("Fortsetzen", "Continue") : t("Los geht’s", "Start")}
                  <ArrowRight />
                </button>
              </div>
            </>
          ) : page === "summary" ? (
            <>
              <span className="eyebrow">{t("Fragebogen · Abschluss", "Questionnaire · Finish")}</span>
              <h1>{t("Ihre Antworten prüfen", "Review your answers")}</h1>
              <div className="summarylist">
                {questions.map((v, i) => (
                  <div className="summaryrow" key={v.id}>
                    <div>
                      <span className="lbl mono">{v.code || v.id}</span>
                      <strong>{catalog(v.title)}</strong>
                      <p>
                        {(c.answers[v.id]?.choice||"").split(" | ").map(x=>catalog(caseText(x))).join(" · ") || t("Offen", "Open")} ·{" "}
                        {c.answers[v.id]?.evidence?.name ||
                          t("Kein Nachweis angefügt", "No evidence attached")}
                      </p>
                    </div>
                    <button className="btn q" onClick={() => move(i)}>
                      {t("Bearbeiten", "Edit")}
                    </button>
                  </div>
                ))}
              </div>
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
                  {t("Antworten einreichen", "Submit answers")} <ArrowRight />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="pillrow">
                <span className="chip mute mono">{q.code || q.id}</span>
                {q.source && <span className="chip mute">{catalog(q.source)}</span>}
                <span className="spacer" />
                {!persistence && (
                  <button
                    aria-pressed={draft.marked}
                    className="btn q small"
                    onClick={() => edit({ ...draft, marked: !draft.marked })}
                  >
                    <Bookmark fill={draft.marked ? "currentColor" : "none"} />
                    {draft.marked ? t("Gemerkt", "Bookmarked") : t("Merken", "Bookmark")}
                  </button>
                )}
              </div>
              <h1 className="question">{catalog(q.title)}</h1>
              <fieldset disabled={busy}>
                <legend className="sr">{t("Antwort wählen", "Select an answer")}</legend>
                {q.type==="MULTI_CHOICE" && <p className="lbl">{t("Mehrere Antworten möglich", "Select all that apply")}</p>}
                {(custom ?? persistence?.choices ?? options).map((s, i) => (
                  <button
                    type="button"
                    aria-pressed={selected.includes(s)}
                    className={"opt " + (selected.includes(s) ? "sel" : "")}
                    key={s}
                    onClick={() => edit({ ...draft, choice: pick(q,draft.choice,s) })}
                  >
                    <span className="key">{String.fromCharCode(65 + i)}</span>
                    {persistence ? catalog(caseText(s)) : catalog(s)}
                    {selected.includes(s) && <Check className="end" />}
                  </button>
                ))}
                <label className="field">
                  {custom && draft.choice===notApplicable
                    ? t("Warum trifft das nicht zu? (mindestens 8 Zeichen)", "Why is this not applicable? (at least 8 characters)")
                    : t("Erläuterung", "Explanation")}{" "}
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
                  {t("Zurück", "Back")}
                </button>
                <button
                  className="btn p"
                  disabled={busy || !answeredQuestion(q,draft)}
                  onClick={() =>
                    act(() =>
                      index + 1 < questions.length
                        ? move(index + 1)
                        : show("summary"),
                    )
                  }
                >
                  {t("Weiter", "Next")} <ArrowRight />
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
                <h2>{t("Nachweis", "Evidence")}</h2>
                <span className="chip mute">
                  {draft.evidence ? t("Angefügt", "Attached") : "Optional"}
                </span>
              </div>
              {q.example && (
                <div className="example">
                  <span className="lbl">
                    {t("Beispiel · so sieht ein guter Nachweis aus", "Example · What good evidence looks like")}
                  </span>
                  <FileText size={38} />
                  <strong>{catalog(q.example)}</strong>
                </div>
              )}
              {q.guidance && (
                <div className="block">
                  <span className="lbl">{t("Darum fragen wir", "Why we ask")}</span>
                  <p className="prose">{catalog(q.guidance)}</p>
                </div>
              )}
              {q.points.length > 0 && (
                <>
                  <h3>{t("Darauf achten wir", "What we check")}</h3>
                  <ol>
                    {q.points.map((p) => (
                      <li key={p}>{catalog(p)}</li>
                    ))}
                  </ol>
                </>
              )}
              <label className={"drop " + (draft.evidence ? "on" : "")}>
                <Paperclip />
                <span>
                  {draft.evidence?.name ||
                    t("Datei hierher ziehen oder auswählen", "Drop or select a file")}
                  <small>
                    {persistence?.attach
                      ? t("PDF, DOCX oder TXT · bis 10 MB", "PDF, DOCX or TXT · up to 10 MB")
                      : t("TXT · bis 8 KB", "TXT · up to 8 KB")}
                  </small>
                </span>
                <input
                  aria-label={t("Nachweis anfügen", "Attach evidence")}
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
                  {t("Nachweis entfernen", "Remove evidence")}
                </button>
              )}
              <div className="foot">
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => act(() => show("pause"))}
                >
                  <Pause />
                  {t("Später fortsetzen", "Continue later")}
                </button>
                <span role="status">{caseText(status)}</span>
              </div>
            </>
          ) : (
            <>
              <span className="lbl">{t("Ihre Themen", "Your topics")}</span>
              <div className="topics">
                {topics.map((topic) => {
                  const set = questions.filter((v) => v.topic === topic);
                  const complete = set.every((v) => answeredQuestion(v,c.answers[v.id]));
                  return (
                    <div
                      className={"topic" + (complete ? " done" : "")}
                      key={topic}
                    >
                      <CheckCircle2 />
                      {catalog(topic)}
                    </div>
                  );
                })}
              </div>
              <div className="foot stack">
                <span className="num">{open}</span>
                <small>
                  {open === 1 ? t("Frage offen", "question left") : t("Fragen offen", "questions left")} · {c.senior}{" "}
                  {t("bewertet Ihre Antworten und gibt den Bericht frei.", "will review your answers and approve the report.")}
                </small>
              </div>
            </>
          )}
        </aside>
      </div>
    </>
  );
}
