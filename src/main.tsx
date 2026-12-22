import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api';
import { dateKey } from './core';
import Notifications from './Notifications';
import { activeKey, finishLogout, journal, logoutKey, remote, type Journal, type User } from './offline';
import { read, remember, viewKey, earlierDrafts, selectDrafts } from './draft';
import { useJournal } from './useJournal';
import { Form, Icon } from './ui';
import Workout from './Workout';
import Diet from './Diet';
import Weight from './Weight';
import Performance from './Performance';
import './style.css';
import './session.css';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .catch(() => console.warn('Não foi possível preparar a abertura offline.'));
}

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
        await finishLogout();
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
  const [session, setSession] = useState<{email: string; initial: Journal} | null>();
  const [error, setError] = useState('');

  async function authenticate(user: User) {
    const email = user.email;
    const initial = await journal(email) ?? await journal(email, { base: await remote(email), generation: 0 });
    if (!initial) throw new Error('Não foi possível preparar o armazenamento local.');
    localStorage.setItem(activeKey, email);
    setSession({ email, initial });
  }

  useEffect(() => {
    async function initialize() {
      if (localStorage.getItem(logoutKey)) {
        setSession(null);
        if (navigator.onLine) void finishLogout().catch(() => {});
        return;
      }
      const email = localStorage.getItem(activeKey);
      if (email) {
        const cached = await journal(email);
        if (cached && localStorage.getItem(activeKey) === email) {
          setSession({ email, initial: cached });
          return;
        }
      }
      const { user } = await api<{ user: User | null }>('session');
      if (user) await authenticate(user);
      else setSession(null);
    }
    void initialize().catch(failure => setError(message(failure)));
    const changed = (event: StorageEvent) => {
      if (event.key === activeKey || event.key === null) location.reload();
    };
    const reconnect = () => { void finishLogout().catch(() => {}); };
    window.addEventListener('storage', changed);
    window.addEventListener('online', reconnect);
    return () => {
      window.removeEventListener('storage', changed);
      window.removeEventListener('online', reconnect);
    };
  }, []);

  if (session === undefined) return <main className="loading"><Brand />{error ?
    <><p role="alert">{error}</p><button className="button button-primary" onClick={() => location.reload()}>Tentar novamente</button></> :
    <p role="status">Carregando…</p>}</main>;
  if (!session) return <Auth onAuthenticated={authenticate} themePicker={themeToggle} />;
  function exit(email: string, logout: boolean) {
    if (logout) localStorage.setItem(logoutKey, email);
    localStorage.removeItem(activeKey);
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.getRegistration()
        .then(reg => reg?.pushManager?.getSubscription())
        .then(subscription => subscription?.unsubscribe()).catch(() => {});
    }
    setSession(null);
    if (logout && navigator.onLine) void finishLogout().catch(() => {});
  }
  return <Dashboard key={session.email} {...session} themeToggle={themeToggle} exit={exit} />;
}

function Dashboard({email, initial, themeToggle, exit}: {
  email: string; initial: Journal; themeToggle: ReactNode; exit: (email: string, logout: boolean) => void;
}) {
  const { state, save, sync, status, conflict, choose } = useJournal(email, initial, () => exit(email, false));
  const [today, setToday] = useState(dateKey);
  const [review, setReview] = useState('');
  const date = review || today;
  selectDrafts(email, date);
  const [tab, setTab] = useState<Tab>(() => read(viewKey(date), { tab: 'workout' as Tab }).tab);
  const main = useRef<HTMLElement>(null);
  const previous = earlierDrafts(today)[0];

  useEffect(() => {
    const refresh = () => {
      if (dateKey() !== today) {
        setReview('');
        setTab('workout');
        setToday(dateKey());
      }
    };
    document.addEventListener('visibilitychange', refresh);
    const interval = setInterval(refresh, 30000);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      clearInterval(interval);
    };
  }, [today]);

  useLayoutEffect(() => {
    const key = viewKey(date);
    const saved = read(key, { tab, y: 0 });
    const position = saved.tab === tab ? saved.y : 0;
    const persist = () => remember(key, { tab, y: window.scrollY });
    window.scrollTo(0, position);
    persist();
    window.addEventListener('scroll', persist, { passive: true });
    window.addEventListener('pagehide', persist);
    return () => {
      window.removeEventListener('scroll', persist);
      window.removeEventListener('pagehide', persist);
    };
  }, [tab, date]);

  function switchDay(next: string) {
    setReview(next);
    setTab(read(viewKey(next || today), { tab: 'workout' as Tab }).tab);
  }

  const Screen = tabs.find((entry) => entry.key === tab)!.Screen;
  return <div className="app-shell">
    <header className="app-header">
      <Brand />
      <div className="header-actions">
        <Notifications />
        {themeToggle}
        <button type="button" className="button button-ghost" aria-label="Atualizar" onClick={() => window.location.reload()}>
          <Icon name="refresh" size={18} /><span>Atualizar</span>
        </button>
        <button type="button" className="button button-ghost" aria-label="Sair" onClick={() => exit(email, true)}>
          <Icon name="logout" size={18} /><span>Sair</span>
        </button>
      </div>
    </header>
    <nav className="app-nav" aria-label="Seções">{tabs.map((item) =>
      <button type="button" key={item.key} aria-current={tab === item.key ? 'page' : undefined} onClick={() => {
        if (tab === item.key) return;
        setTab(item.key);
        main.current?.focus({ preventScroll: true });
      }}><Icon name={item.icon} size={22} />{item.label}</button>,
    )}</nav>
    <main className="app-main" ref={main} tabIndex={-1}>
      {status && <div className="sync-note" role="status">{status}
        {!conflict && <button onClick={() => void sync()}>Sincronizar</button>}
      </div>}
      {conflict && <div className="sync-note" role="alert">
        <strong>{conflict.label}</strong>
        {(['local', 'remote'] as const).map(side => <button key={side} onClick={() => choose(side)}>
          {side === 'local' ? 'Este aparelho' : 'Servidor'} · {JSON.stringify(conflict[side]) ?? 'Excluído'}
        </button>)}
      </div>}
      {(review || previous) && <div className="resume-note">
        {review ? 'Editando ' + review : 'Rascunho de ' + previous}
        <button onClick={() => switchDay(review ? '' : previous)}>{review ? 'Voltar para hoje' : 'Recuperar'}</button>
      </div>}
      <Screen key={date} state={state} today={date} save={save} />
    </main>
  </div>;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível carregar o app.';
}

createRoot(document.getElementById('root')!).render(<App />);
