import { createPortal } from 'react-dom';
import { useEffect, useState } from 'react';
import { Modal } from './ui';
import { api } from './api';

type Category = 'workout' | 'meals' | 'body' | 'records' | 'conflicts';
type Settings = { timezone: string; categories: Record<Category, { enabled: boolean; time: string }> };
const labels: Record<Category, string> = {
  workout: 'Treino programado',
  meals: 'Refeições ainda não registradas',
  body: 'Peso e medidas',
  records: 'Recordes pessoais',
  conflicts: 'Conflitos de sincronização',
};
const initial: Settings = {
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo',
  categories: {
    workout: { enabled: false, time: '08:00' }, meals: { enabled: false, time: '20:00' },
    body: { enabled: false, time: '19:00' }, records: { enabled: false, time: '20:00' }, conflicts: { enabled: false, time: '09:00' },
  },
};

export default function Notifications() {
  const [settings, setSettings] = useState(initial);
  const [subscribed, setSubscribed] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setBusy(true);
    setStatus('');
    void api<{ settings: Settings; subscribed: boolean }>('notifications/settings').then(async (result) => {
      const registration = await navigator.serviceWorker?.getRegistration();
      const subscription = await registration?.pushManager?.getSubscription();
      if (active) { setSettings({ ...initial, ...result.settings, categories: { ...initial.categories, ...result.settings.categories } }); setSubscribed(result.subscribed && Boolean(subscription)); }
    }).catch(() => { if (active) setStatus('Conecte-se para carregar as preferências de notificações.'); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [open]);

  async function enable() {
    setBusy(true); setStatus('');
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error('Este navegador não oferece notificações push.');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Permita notificações nas configurações do iPhone para ativá-las.');
      const { publicKey } = await api<{ publicKey: string }>('notifications/config');
      if (!publicKey) throw new Error('Notificações ainda não estão configuradas no servidor.');
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration?.active) throw new Error('Aguarde a preparação do app e tente novamente.');
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) });
      await api('notifications/subscribe', 'POST', { subscription: subscription.toJSON() });
      setSubscribed(true); setStatus('Notificações ativadas.');
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Não foi possível ativar notificações.'); }
    finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration?.active) throw new Error('Aguarde a preparação do app e tente novamente.');
      await registration.pushManager.getSubscription().then((subscription) => subscription?.unsubscribe());
      await api('notifications/unsubscribe', 'POST', {});
      setSubscribed(false); setStatus('Notificações desativadas.');
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Não foi possível desativar notificações.'); }
    finally { setBusy(false); }
  }

  async function save(next: Settings) {
    setBusy(true);
    setSettings(next);
    try { await api('notifications/settings', 'PUT', { settings: next, timezone: next.timezone }); setStatus('Preferências salvas.'); }
    catch (error) { setSettings(settings); setStatus('Não foi possível salvar. Verifique sua conexão.'); }
    finally { setBusy(false); }
  }

  return <>
    <button type="button" aria-label="Notificações" className="button button-ghost" onClick={() => setOpen(true)}>
      <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>
      </svg>
    </button>
    {open && createPortal(<Modal title="Notificações" close={() => setOpen(false)}>
      <div className="stack push-preferences">
        <p>Escolha os lembretes e o horário aproximado de cada um.</p>
        {Object.entries(labels).map(([key, label]) => {
          const category = key as Category;
          const preference = settings.categories[category];
          return <div className="row between" key={category}>
            <label>{label}<input disabled={busy} type="time" value={preference.time} onChange={(event) => void save({ ...settings, categories: { ...settings.categories, [category]: { ...preference, time: event.target.value } } })} /></label>
            <input disabled={busy} aria-label={`Ativar ${label}`} type="checkbox" checked={preference.enabled} onChange={(event) => void save({ ...settings, categories: { ...settings.categories, [category]: { ...preference, enabled: event.target.checked } } })} />
          </div>;
        })}
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void (subscribed ? disable() : enable())}>
          {busy ? 'Aguarde…' : subscribed ? 'Desativar notificações' : 'Ativar notificações'}
        </button>
        {status && <p role="status">{status}</p>}
      </div>
    </Modal>, document.body)}
  </>;
}

function decodeKey(value: string) {
  const padded = value + '='.repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0));
}
