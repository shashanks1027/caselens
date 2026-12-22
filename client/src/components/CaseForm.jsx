import { useState } from 'react';

export default function CaseForm({ initial = {}, submitLabel, onSubmit, onCancel }) {
  const [v, setV] = useState({
    title: initial.title || '',
    description: initial.description || '',
    jurisdiction: initial.jurisdiction || '',
    charges: initial.charges || '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSubmit(v);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <label>
        Title
        <input value={v.title} onChange={set('title')} placeholder="e.g. State v. Rao" required minLength={3} maxLength={150} autoFocus />
      </label>
      <label>
        Description <span className="optional">optional</span>
        <textarea value={v.description} onChange={set('description')} rows={3} maxLength={2000} placeholder="What happened, and what stage the case is at" />
      </label>
      <div className="form-row">
        <label>
          Jurisdiction <span className="optional">optional</span>
          <input value={v.jurisdiction} onChange={set('jurisdiction')} maxLength={120} placeholder="e.g. India (BNS), England & Wales" />
        </label>
        <label>
          Charges <span className="optional">optional</span>
          <input value={v.charges} onChange={set('charges')} maxLength={1000} placeholder="e.g. Murder, s.103 BNS" />
        </label>
      </div>
      <p className="hint">Jurisdiction and charges sharpen the legal mapping. If left blank, CaseLens works them out from the documents.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
