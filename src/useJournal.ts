import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import { resolveBarcodes } from './barcode-cache';
import { mergeStates, emptyState, same, type Decisions, type Conflict } from './merge';
import { activeKey, currentState, journal, remote, type Journal, type Snapshot } from './offline';
import type { AppState } from './types';

export function useJournal(email: string, initial: Journal, expired: () => void) {
  const [entry, setEntry] = useState(initial);
  const [status, setStatus] = useState('');
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const choices = useRef<Decisions>({});
  const running = useRef(false);
  const requested = useRef(false);
  const current = useRef(initial);
  const alive = useRef(true);
  const active = () => alive.current && localStorage.getItem(activeKey) === email;

  async function commit(next: Journal) {
    if (!active()) throw new Error('Entre novamente para continuar.');
    const stored = await journal(email, next);
    if (stored && active()) {
      current.current = stored;
      setEntry(stored);
    }
  }

  async function save(state: AppState) {
    if (current.current !== entry) throw new Error('Dados atualizados. Confira e salve novamente.');
    await commit({ ...entry, pending: state });
    setStatus('Salvo no dispositivo');
    void sync();
    return true;
  }

  async function sync() {
    if (!active()) return;
    if (!navigator.onLine) {
      setStatus('Sem conexão · dados locais');
      return;
    }
    if (running.current) {
      requested.current = true;
      return;
    }
    running.current = true;
    let retries = 0;
    try {
      do {
        requested.current = false;
        const start = current.current;
        const latest = await remote(email);
        if (!active() || start !== current.current) continue;
        let state = latest.state ?? emptyState;
        if (start.pending) {
          const result = mergeStates(start.base.state ?? emptyState, start.pending, state, choices.current);
          if (result.conflicts.length) {
            setConflicts(result.conflicts);
            setStatus('Escolha qual alteração manter');
            const key = 'gym-conflict:' + email;
            if (localStorage.getItem(key) !== String(latest.revision)) {
              await api('notifications/conflict', 'POST', {}, undefined, email)
                .then(() => localStorage.setItem(key, String(latest.revision))).catch(() => {});
            }
            continue;
          }
          state = result.state;
        }
        setConflicts([]);
        const resolved = await resolveBarcodes(state);
        if (!active() || start !== current.current) continue;
        let acknowledged = latest;
        if (!same(resolved, latest.state ?? emptyState)) {
          try {
            acknowledged = await api<Snapshot>('state', 'PUT',
              { state: resolved, revision: latest.revision }, undefined, email);
          } catch (error) {
            if (error instanceof ApiError && error.status === 409 && retries++ < 2) {
              requested.current = true;
              continue;
            }
            throw error;
          }
        }
        if (!active() || start !== current.current) continue;
        if (start.pending || acknowledged.revision !== start.base.revision) {
          await commit({ generation: start.generation, base: acknowledged });
        }
        const conflictKey = 'gym-conflict:' + email;
        if (localStorage.getItem(conflictKey)) {
          await api('notifications/conflict', 'DELETE', undefined, undefined, email)
            .then(() => localStorage.removeItem(conflictKey)).catch(() => {});
        }
        choices.current = {};
        setStatus(resolved.meals.some(m => m.items.some(i => i.barcodePending)) ? 'Consulta de produto pendente' : '');
      } while (requested.current && active());
    } catch (error) {
      if (!active()) return;
      if (error instanceof ApiError && error.status === 401) { expired(); return; }
      setStatus(error instanceof Error && !(error instanceof TypeError)
        ? error.message : 'Sem conexão · dados locais');
    } finally {
      running.current = false;
    }
  }

  useEffect(() => {
    const refresh = () => { if (!document.hidden) void sync(); };
    const offline = () => setStatus('Sem conexão · dados locais');
    const warning = () => setStatus('Sem espaço para guardar o rascunho. Libere espaço no dispositivo.');
    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('offline', offline);
    window.addEventListener('gym-storage-error', warning);
    document.addEventListener('visibilitychange', refresh);
    const timer = setInterval(() => {
      const value = current.current;
      if (value.pending || currentState(value).meals.some(m => m.items.some(i => i.barcodePending))) refresh();
    }, 60000);
    return () => {
      alive.current = false;
      clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', offline);
      window.removeEventListener('gym-storage-error', warning);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [email]);

  function choose(option: 'local' | 'remote') {
    choices.current[conflicts[0].key] = option;
    setConflicts(conflicts.slice(1));
    if (conflicts.length === 1) void sync();
  }

  return { state: currentState(entry), save, sync, status, conflict: conflicts[0], choose };
}
