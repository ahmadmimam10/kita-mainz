"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ApiError, apiConfigured, askAssistant, type ChatMessage, serviceStatus } from "@/lib/api";
import { Icon } from "./icons";
import { useApp } from "./providers";
import "@/styles/assistant.css";

const suggestions = [
  "Welche Stadtteile haben bei U2 den größten Handlungsbedarf?",
  "Was passiert, wenn die Kita Zeughausgasse 2027 schließt?",
  "Was bewirken 40 neue Ü2-Plätze in der Neustadt ab 2028?",
];

const markdownComponents: Components = {
  table: ({ children }) => <div className="assistant-table" tabIndex={0}><table>{children}</table></div>,
  a: ({ children, href }) => <a href={href} rel="noreferrer" target="_blank">{children}</a>,
};

export function Assistant() {
  const { assistantOpen, assistantRequest, closeAssistant, openAssistant, year } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [ready, setReady] = useState<boolean | null>(apiConfigured ? null : false);
  const [mounted, setMounted] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const handledRequest = useRef(0);
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;

  useEffect(() => {
    if (!assistantOpen || !apiConfigured) return;
    let cancelled = false;
    void serviceStatus().then((status) => { if (!cancelled) setReady(status.assistant); });
    return () => { cancelled = true; };
  }, [assistantOpen]);

  // Einmal geöffnet bleibt das Fenster im Dokument, damit das Schließen animiert werden kann.
  useEffect(() => { if (assistantOpen) setMounted(true); }, [assistantOpen]);

  const ask = useCallback(async (question: string) => {
    const clean = question.trim().slice(0, 2000);
    if (!clean) return;
    const next: ChatMessage[] = [...messagesRef.current, { role: "user", content: clean }];
    setMessages(next);
    setInput("");
    setError("");
    setLoading(true);
    try {
      const payload = await askAssistant(next.slice(-14), year);
      setMessages((current) => [...current, { role: "assistant", content: payload.answer }]);
      if (typeof payload.remaining === "number") setRemaining(payload.remaining);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "NOT_CONFIGURED") setReady(false);
      setError(caught instanceof Error ? caught.message : "Die Antwort konnte nicht geladen werden.");
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    if (!assistantOpen) return;
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [assistantOpen, messages, loading]);

  useEffect(() => {
    if (!assistantOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeAssistant(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [assistantOpen, closeAssistant]);

  useEffect(() => {
    if (!assistantOpen || !assistantRequest || handledRequest.current === assistantRequest.id || loading) return;
    handledRequest.current = assistantRequest.id;
    void ask(assistantRequest.question);
  }, [ask, assistantOpen, assistantRequest, loading]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!loading) void ask(input);
  }

  const unavailable = ready === false;

  return (
    <>
      <button
        aria-expanded={assistantOpen}
        aria-haspopup="dialog"
        className="assistant-launch"
        data-hidden={assistantOpen}
        onClick={() => openAssistant()}
        type="button"
      >
        <Icon name="chat" size={18} />
        <span>Frage stellen</span>
      </button>

      {mounted && (
        <div className="assistant-layer" data-open={assistantOpen} inert={!assistantOpen}>
          <button aria-label="Assistent schließen" className="assistant-backdrop" onClick={closeAssistant} tabIndex={-1} type="button" />
          <aside aria-label="KI-Assistent zum Kita-Bedarfsplan" aria-modal="true" className="assistant" role="dialog">
            <header className="assistant-head">
              <div>
                <strong>Assistent</strong>
                <span>Antwortet aus den Daten des Bedarfsplans · Planungsjahr {year}</span>
              </div>
              {messages.length > 0 && (
                <button className="btn btn-quiet btn-small" onClick={() => { setMessages([]); setError(""); }} type="button">Neu beginnen</button>
              )}
              <button aria-label="Assistent schließen" className="assistant-close" onClick={closeAssistant} type="button"><Icon name="close" size={18} /></button>
            </header>

            <div aria-live="polite" className="assistant-body">
              {messages.length === 0 && (
                <div className="assistant-intro">
                  <h2>Was möchten Sie wissen?</h2>
                  <p>
                    Fragen Sie frei nach Kennzahlen, Stadtteilen und Einrichtungen – oder lassen Sie ein Szenario
                    durchrechnen: eine Schließung, zusätzliche Plätze, mehr oder weniger Kinder.
                  </p>
                  {unavailable ? (
                    <div className="note warn">
                      <div>
                        <strong>Der Assistent ist noch nicht eingerichtet.</strong><br />
                        Er braucht einen kleinen Hilfsdienst mit hinterlegtem KI-Schlüssel. Sobald dieser eingerichtet ist,
                        beantwortet er hier Ihre Fragen. Alle Zahlen finden Sie bis dahin direkt auf den Seiten.
                      </div>
                    </div>
                  ) : (
                    <ul className="assistant-suggestions">
                      {suggestions.map((suggestion) => (
                        <li key={suggestion}><button onClick={() => void ask(suggestion)} type="button">{suggestion}<span aria-hidden="true">→</span></button></li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {messages.map((message, index) => (
                <article className="assistant-message" data-role={message.role} key={`${message.role}-${index}`}>
                  {message.role === "assistant"
                    ? <div className="assistant-prose"><ReactMarkdown components={markdownComponents} remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown></div>
                    : <p>{message.content}</p>}
                </article>
              ))}
              {loading && <div className="assistant-typing" role="status"><i /><i /><i /><span>Antwort wird erstellt …</span></div>}
              {error && <div className="note error" role="alert">{error}</div>}
              <div ref={endRef} />
            </div>

            <form className="assistant-form" onSubmit={submit}>
              <div className="assistant-input">
                <textarea
                  aria-label="Ihre Frage"
                  disabled={unavailable}
                  maxLength={2000}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      if (!loading) void ask(input);
                    }
                  }}
                  placeholder={unavailable ? "Noch nicht eingerichtet" : "Frage eingeben …"}
                  ref={inputRef}
                  rows={2}
                  value={input}
                />
                <button aria-label="Frage senden" disabled={loading || unavailable || !input.trim()} type="submit"><Icon name="send" size={17} /></button>
              </div>
              <p>
                <span>KI kann Fehler machen – wichtige Angaben im Bedarfsplan prüfen. Bitte keine personenbezogenen Daten eingeben.</span>
                {remaining !== null && <b>Noch {remaining} Fragen in dieser Stunde</b>}
              </p>
            </form>
          </aside>
        </div>
      )}
    </>
  );
}
