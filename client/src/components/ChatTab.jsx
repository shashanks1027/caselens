import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Cite } from './SourceViewer.jsx';
import Spinner from './Spinner.jsx';

const SUGGESTIONS = ['Who are the key witnesses and what did each see?', 'What physical evidence links the accused to the scene?', 'Where do the timings in the statements disagree?'];

// Inline formatting: **bold**, *italic*, `code` and [n] citation markers. Built as React
// elements, never as HTML, so nothing in an answer can inject markup.
const INLINE = /(\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|`[^`\n]+`|\[\d+\])/g;

function Inline({ text, byN }) {
  return text.split(INLINE).map((part, i) => {
    if (!part) return null;
    const cite = /^\[(\d+)\]$/.exec(part);
    if (cite) return byN[cite[1]] ? <Cite key={i} c={byN[cite[1]]} label={cite[1]} /> : <Fragment key={i}>{part}</Fragment>;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

// Block formatting: paragraphs, "- " / "1. " lists and "#" headings
function parseBlocks(text) {
  const blocks = [];
  for (const line of text.split('\n')) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
    const last = blocks.at(-1);
    if (bullet || numbered) {
      const type = bullet ? 'ul' : 'ol';
      if (last?.type === type) last.items.push((bullet || numbered)[1]);
      else blocks.push({ type, items: [(bullet || numbered)[1]] });
    } else if (heading) {
      blocks.push({ type: 'h', text: heading[1] });
    } else if (!line.trim()) {
      blocks.push({ type: 'gap' });
    } else if (last?.type === 'p') {
      last.text += `\n${line}`;
    } else {
      blocks.push({ type: 'p', text: line });
    }
  }
  return blocks.filter((b) => b.type !== 'gap');
}

function AnswerText({ text, citations }) {
  const byN = Object.fromEntries((citations || []).map((c) => [c.n, c]));
  return parseBlocks(text).map((b, i) => {
    if (b.type === 'h') return <p key={i} className="answer-heading"><Inline text={b.text} byN={byN} /></p>;
    if (b.type === 'p') return <p key={i}><Inline text={b.text} byN={byN} /></p>;
    const List = b.type;
    return (
      <List key={i}>
        {b.items.map((item, j) => (
          <li key={j}><Inline text={item} byN={byN} /></li>
        ))}
      </List>
    );
  });
}

// Plain text for pasting into notes: markers become "(statement.pdf p.2)", formatting is dropped
export function answerToPlainText(text, citations) {
  const byN = Object.fromEntries((citations || []).map((c) => [c.n, c]));
  return text
    .replace(/(?:\[\d+\])+/g, (run) => {
      const refs = [...run.matchAll(/\[(\d+)\]/g)].map((m) => byN[m[1]]).filter(Boolean);
      return refs.length ? ` (${refs.map((c) => `${c.filename} p.${c.page}`).join('; ')})` : '';
    })
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/ +\(/g, ' (');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers, or clipboard access blocked
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

function CopyButton({ message }) {
  const [state, setState] = useState('');
  useEffect(() => {
    if (!state) return;
    const t = setTimeout(() => setState(''), 2000);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      onClick={async () => setState((await copyText(answerToPlainText(message.content, message.citations))) ? 'Copied' : "Couldn't copy")}
    >
      <span aria-live="polite">{state || 'Copy'}</span>
    </button>
  );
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

  // Braces matter: scrollIntoView() returns a Promise in current Chromium, and an arrow that
  // returned it would hand React a non-function "cleanup" that crashes on the next render
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, busy]);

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
                <div className="msg-tools">
                  <CopyButton message={m} />
                </div>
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
        {busy && (
          <div className="msg msg-assistant muted" role="status">
            <Spinner /> Reading the documents…
          </div>
        )}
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
          aria-label="Your question"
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
