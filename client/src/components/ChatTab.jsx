import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Cite } from './SourceViewer.jsx';

const SUGGESTIONS = ['Who are the key witnesses and what did each see?', 'What physical evidence links the accused to the scene?', 'Where do the timings in the statements disagree?'];

// Turns "text [1] more [2]" into text with clickable citation markers
function AnswerText({ text, citations }) {
  const byN = Object.fromEntries((citations || []).map((c) => [c.n, c]));
  return text.split('\n').map((line, li) => (
    <p key={li}>
      {line.split(/(\[\d+\])/g).map((part, i) => {
        const m = /^\[(\d+)\]$/.exec(part);
        if (!m) return <Fragment key={i}>{part}</Fragment>;
        const c = byN[m[1]];
        return c ? <Cite key={i} c={c} label={m[1]} /> : <Fragment key={i}>{part}</Fragment>;
      })}
    </p>
  ));
}

export default function ChatTab({ caseId, readyCount }) {
  const [messages, setMessages] = useState(null);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    api(`/cases/${caseId}/chat`)
      .then((d) => setMessages(d.messages))
      .catch((e) => setError(e.message));
  }, [caseId]);

  useEffect(() => endRef.current?.scrollIntoView({ block: 'end' }), [messages, busy]);

  async function ask(q) {
    const text = q.trim();
    if (text.length < 2 || busy) return;
    setBusy(true);
    setError('');
    setQuestion('');
    setMessages((m) => [...m, { _id: 'pending', role: 'user', content: text }]);
    try {
      const d = await api(`/cases/${caseId}/chat`, { method: 'POST', body: { question: text } });
      setMessages((m) => [...m.filter((x) => x._id !== 'pending'), ...d.messages]);
    } catch (e) {
      setMessages((m) => m.filter((x) => x._id !== 'pending'));
      setQuestion(text);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (!confirm('Clear this conversation?')) return;
    await api(`/cases/${caseId}/chat`, { method: 'DELETE' });
    setMessages([]);
  }

  if (!readyCount) return <p className="muted center pad">Upload and process documents to ask questions about them.</p>;

  return (
    <section className="chat">
      <div className="chat-log">
        {messages?.length === 0 && (
          <div className="empty">
            <p className="muted">Ask anything about the case. Answers cite the page they come from.</p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="btn btn-ghost" onClick={() => ask(s)}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {messages?.map((m) => (
          <div key={m._id} className={`msg msg-${m.role}`}>
            {m.role === 'assistant' ? (
              <>
                <AnswerText text={m.content} citations={m.citations} />
                {m.citations?.length > 0 && (
                  <details className="sources">
                    <summary>{m.citations.length} source{m.citations.length === 1 ? '' : 's'}</summary>
                    {m.citations.map((c) => (
                      <div key={c.n} className="source">
                        <Cite c={c} label={`[${c.n}] ${c.filename} p.${c.page}`} />
                        <p className="muted small">{c.excerpt}…</p>
                      </div>
                    ))}
                  </details>
                )}
              </>
            ) : (
              <p>{m.content}</p>
            )}
          </div>
        ))}
        {busy && <div className="msg msg-assistant muted">Reading the documents…</div>}
        <div ref={endRef} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              ask(question);
            }
          }}
          rows={2}
          maxLength={2000}
          placeholder="Ask about the case…"
        />
        <div className="chat-actions">
          <button className="btn btn-primary" disabled={busy || question.trim().length < 2}>Ask</button>
          {messages?.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clear}>Clear</button>
          )}
        </div>
      </form>
    </section>
  );
}
