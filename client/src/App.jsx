import { useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { THEMES, getTheme, setTheme } from './theme.js';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import AuthPage from './pages/AuthPage.jsx';
import CasesPage from './pages/CasesPage.jsx';
import CasePage from './pages/CasePage.jsx';

const THEME_LABEL = { system: 'System theme', light: 'Light', dark: 'Dark' };

function ThemeSelect() {
  const [theme, set] = useState(getTheme);
  return (
    <select
      className="theme-select"
      aria-label="Colour theme"
      value={theme}
      onChange={(e) => {
        setTheme(e.target.value);
        set(e.target.value);
      }}
    >
      {THEMES.map((t) => (
        <option key={t} value={t}>
          {THEME_LABEL[t]}
        </option>
      ))}
    </select>
  );
}

function Shell({ children }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  return (
    <div className="app">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="topbar">
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" width="24" height="24" />
          CaseLens
        </Link>
        <div className="topbar-right">
          <span className="muted hide-sm">{user.name}</span>
          <ThemeSelect />
          <button className="btn btn-ghost" onClick={logout}>
            Sign out
          </button>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="container">
        <ErrorBoundary resetKey={location.pathname}>{children}</ErrorBoundary>
      </main>
    </div>
  );
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-screen muted">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Shell>{children}</Shell>;
}

export default function App() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthPage mode="login" />} />
      <Route path="/register" element={user ? <Navigate to="/" replace /> : <AuthPage mode="register" />} />
      <Route path="/" element={<RequireAuth><CasesPage /></RequireAuth>} />
      <Route path="/cases/:id" element={<RequireAuth><CasePage /></RequireAuth>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
