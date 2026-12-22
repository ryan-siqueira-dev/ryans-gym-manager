import { useLayoutEffect, useState, type Dispatch, type SetStateAction } from 'react';

let account = '';
let day = '';
const mounted = new Set<string>();

export function accountKey() { return account; }
export function selectDrafts(email: string, date: string) {
  account = 'gym:' + encodeURIComponent(email) + ':';
  day = date;
}

export function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) return JSON.parse(raw) as T;
  } catch { /* Missing storage must not prevent the login screen from opening. */ }
  return fallback;
}

export function remember(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    window.dispatchEvent(new Event('gym-storage-error'));
  }
}

function prefix(date: string) { return account + date + ':'; }
export function viewKey(date: string) { return prefix(date) + 'view:screen'; }

export function earlierDrafts(today: string) {
  const days = new Set<string>();
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(account)) continue;
    const found = /^(\d{4}-\d\d-\d\d):(?!view:)/.exec(key.slice(account.length));
    if (found && found[1] < today) days.add(found[1]);
  }
  return [...days].sort().reverse();
}

export function clearFormDrafts() {
  for (const key of mounted) localStorage.removeItem(key);
}

// Persist only fields the user changed. Keep navigation state when saving a form.
export function useDraft<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>];
export function useDraft<T = undefined>(key: string): [T | undefined, Dispatch<SetStateAction<T | undefined>>];
export function useDraft<T>(key: string, initial?: T | (() => T)) {
  const id = prefix(day) + key;
  const [field, setField] = useState(() => ({ id, value: read<T | undefined>(id,
    typeof initial === 'function' ? (initial as () => T)() : initial), dirty: false }));
  if (field.id !== id) {
    const fallback = typeof initial === 'function' ? (initial as () => T)() : initial;
    setField({ id, value: read(id, fallback), dirty: false });
  }
  useLayoutEffect(() => {
    if (field.dirty) remember(field.id, field.value);
  }, [field]);
  useLayoutEffect(() => {
    if (!key.startsWith('view:')) mounted.add(id);
    return () => { mounted.delete(id); };
  }, [id, key]);
  const change = (action: SetStateAction<T | undefined>) => setField(previous => ({
    id, dirty: true, value: typeof action === 'function'
      ? (action as (prev: T | undefined) => T | undefined)(previous.value) : action,
  }));
  return [field.value, change];
}
