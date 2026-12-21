import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { api, ApiError } from './api';
import { dateKey } from './core';
import type { AppState } from './types';
import { Form, Icon } from './ui';
import Workout from './Workout';
import Diet from './Diet';
import Weight from './Weight';
import Performance from './Performance';
import './style.css';

type User = { email: string };
type Snapshot = { state: AppState | null; revision: number };
const emptyState: AppState = { days: [], sets: [], goals: [], meals: [], weights: [], measurements: [] };
const tabs = [
  { key: 'workout', label: 'Treino', icon: 'dumbbell', Screen: Workout },
  { key: 'diet', label: 'Dieta', icon: 'fork', Screen: Diet },
  { key: 'weight', label: 'Corpo', icon: 'scale', Screen: Weight },
  { key: 'performance', label: 'Desempenho', icon: 'trend', Screen: Performance },
] as const;
type Tab = typeof tabs[number]['key'];

function Brand() {
  return <div className="brand"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>RyansGym<span className="brand-dot">.</span></div>;
}

type ThemePreference = 'system' | 'light' | 'dark';

function useThemeToggle() {
  const [preference, setPreference] = useState<ThemePreference>(() => {
    const saved = document.documentElement.dataset.themePreference;
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  });
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');

  useEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)');
    function applyTheme() {
      const theme = preference === 'system' ? (system.matches ? 'dark' : 'light') : preference;
      document.documentElement.dataset.theme = theme;
      setDark(theme === 'dark');
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content',
        theme === 'dark' ? '#171719' : '#f3f3f4');
    }
    applyTheme();
    if (preference === 'system') {
      system.addEventListener('change', applyTheme);
      return () => system.removeEventListener('change', applyTheme);
    }
  }, [preference]);

  function toggleTheme() {
    const next: ThemePreference = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    setPreference(next);
    try {
      localStorage.setItem('ryansgym-theme', next);
    } catch {
      // Keep the selection for this visit if storage is unavailable.
    }
  }

  return <button type="button" className="button button-ghost theme-toggle"
    aria-label={dark ? 'Ativar tema claro' : 'Ativar tema escuro'}
    title={dark ? 'Ativar tema claro' : 'Ativar tema escuro'} onClick={toggleTheme}>
    <Icon name={dark ? 'sun' : 'moon'} size={20} />
  </button>;
}

function Auth({ onAuthenticated, themePicker }: { onAuthenticated: (user: User) => Promise<void>; themePicker: ReactNode }) {
  const [register, setRegister] = useState(false);
  return <main className="auth-layout">
    <section className="auth-intro"><Brand /><h1>Seu ritmo,<br />todo dia.</h1><p>Treino, alimentação e medidas corporais em um só lugar.</p></section>
    <section className="surface auth-form">
      <div className="row between section-heading">
        <h2>{register ? 'Criar conta' : 'Entrar'}</h2>
        {themePicker}
      </div>
      <Form key={String(register)} action={register ? 'Criar conta' : 'Entrar'} onDone={() => {}} onSave={async (data) => {
        const result = await api<{ user: User }>(register ? 'register' : 'login', 'POST', Object.fromEntries(data));
        await onAuthenticated(result.user);
      }}>
        <label>E-mail<input name="email" type="email" autoComplete="email" required /></label>
        <label>Senha<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={8} required /></label>
      </Form>
      <button type="button" className="button button-ghost" onClick={() => setRegister(!register)}>{register ? 'Já tenho conta' : 'Criar uma conta'}</button>
    </section>
  </main>;
}

function App() {
  const themeToggle = useThemeToggle();
  const [user, setUser] = useState<User | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>({ state: null, revision: 0 });
  const [tab, setTab] = useState<Tab>('workout');
  const [today, setToday] = useState(dateKey);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sectionVersion, setSectionVersion] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const { user: current } = await api<{ user: User | null }>('session');
        const initial = current ? await api<Snapshot>('state') : null;
        if (!active) return;
        if (initial) setSnapshot(initial);
        setUser(current);
        setPhase('ready');
      } catch (failure) {
        if (!active) return;
        setError(message(failure));
        setPhase('error');
      }
    }
    void initialize();
    const refresh = () => setToday(dateKey());
    document.addEventListener('visibilitychange', refresh);
    const interval = setInterval(refresh, 30000);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', refresh);
      clearInterval(interval);
      clearTimeout(timer.current);
    };
  }, []);

  function notify(text: string) {
    clearTimeout(timer.current);
    setNotice(text);
    timer.current = setTimeout(() => setNotice(''), 5500);
  }

  async function authenticate(account: User) {
    setSnapshot(await api<Snapshot>('state'));
    setUser(account);
  }

  async function save(next: AppState) {
    try {
      setSnapshot(await api<Snapshot>('state', 'PUT', { state: next, revision: snapshot.revision }));
      return true;
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        setSnapshot(await api<Snapshot>('state'));
        setSectionVersion((version) => version + 1);
        notify('Os dados foram atualizados em outro aparelho. Abra o formulário novamente.');
        return false;
      }
      throw failure;
    }
  }

  async function logout() {
    try {
      await api('logout', 'POST', {});
      setUser(null);
      setSnapshot({ state: null, revision: 0 });
      setTab('workout');
    } catch (failure) { notify(message(failure)); }
  }

  if (phase !== 'ready') return <main className="loading"><Brand />{phase === 'loading' ?
    <p role="status">Carregando…</p> : <><p role="alert">{error}</p><button className="button button-primary" onClick={() => location.reload()}>Tentar novamente</button></>}</main>;
  if (!user) return <Auth onAuthenticated={authenticate} themePicker={themeToggle} />;

  const Screen = tabs.find((entry) => entry.key === tab)!.Screen;
  return <div className="app-shell">
    <header className="app-header">
      <Brand />
      <div className="header-actions">
        {themeToggle}
        <button type="button" className="button button-ghost" aria-label="Atualizar" onClick={() => window.location.reload()}>
          <Icon name="refresh" size={18} /><span>Atualizar</span>
        </button>
        <button type="button" className="button button-ghost" aria-label="Sair" onClick={logout}>
          <Icon name="logout" size={18} /><span>Sair</span>
        </button>
      </div>
    </header>
    <nav className="app-nav" aria-label="Seções">{tabs.map((item) =>
      <button type="button" key={item.key} aria-current={tab === item.key ? 'page' : undefined} onClick={() => {
        if (tab === item.key) return;
        setTab(item.key);
        window.scrollTo(0, 0);
        main.current?.focus({ preventScroll: true });
      }}><Icon name={item.icon} size={22} />{item.label}</button>,
    )}</nav>
    <main className="app-main" ref={main} tabIndex={-1}>
      <Screen key={`${sectionVersion}-${today}`} state={snapshot.state ?? emptyState} today={today} save={save} />
    </main>
    <div role="status" aria-live="polite" className={notice ? 'toast' : undefined}>{notice}</div>
  </div>;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível carregar o app.';
}

createRoot(document.getElementById('root')!).render(<App />);
