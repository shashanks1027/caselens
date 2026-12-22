import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

export default function AuthPage({ mode }) {
  const { login, register } = useAuth();
  const isLogin = mode === 'login';
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (isLogin) await login(form.email, form.password);
      else await register(form.name, form.email, form.password);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-intro">
        <div className="brand brand-lg">
          <img src="/favicon.svg" alt="" width="36" height="36" />
          CaseLens
        </div>
        <p className="lead">An AI research assistant for criminal case files.</p>
        <ul className="feature-list">
          <li>A single timeline built from every statement and report</li>
          <li>Contradictions between witnesses, with the quotes side by side</li>
          <li>Each charge broken into its elements and matched to the evidence</li>
          <li>Questions answered with citations to the exact page</li>
        </ul>
      </div>
      <form className="card auth-card" onSubmit={submit}>
        <h1>{isLogin ? 'Sign in' : 'Create your account'}</h1>
        {!isLogin && (
          <label>
            Name
            <input value={form.name} onChange={set('name')} autoComplete="name" required minLength={2} />
          </label>
        )}
        <label>
          Email
          <input type="email" value={form.email} onChange={set('email')} autoComplete="email" required />
        </label>
        <label>
          Password
          <input
            type="password"
            value={form.password}
            onChange={set('password')}
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            required
            minLength={isLogin ? 1 : 8}
          />
          {!isLogin && <span className="hint">At least 8 characters</span>}
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Please wait…' : isLogin ? 'Sign in' : 'Create account'}
        </button>
        <p className="muted small center">
          {isLogin ? (
            <>New here? <Link to="/register">Create an account</Link></>
          ) : (
            <>Already have an account? <Link to="/login">Sign in</Link></>
          )}
        </p>
      </form>
    </div>
  );
}
