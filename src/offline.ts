import { api, ApiError } from './api';
import { emptyState } from './merge';
import type { AppState } from './types';

export type User = { email: string };
export type Snapshot = { state: AppState | null; revision: number };
export type Journal = { base: Snapshot; pending?: AppState; generation: number };
export const currentState = (j: Journal) => j.pending ?? j.base.state ?? emptyState;
export const activeKey = 'gym-active';
export const logoutKey = 'gym-logout';

let db: Promise<IDBDatabase> | undefined;
function open() {
  return db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ryansgym-offline', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('journals');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// A single atomic record holds both the acknowledged revision and unsent edits.
// An old tab cannot overwrite a newer save made by another window.
export async function journal(email: string, next?: Journal): Promise<Journal | undefined> {
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('journals', next ? 'readwrite' : 'readonly');
    const store = transaction.objectStore('journals');
    const get = store.get(email);
    let result: Journal | undefined;
    get.onsuccess = () => {
      result = get.result;
      if (!next) return;
      if ((result?.generation ?? 0) !== next.generation) {
        transaction.abort();
        return;
      }
      result = { ...next, generation: next.generation + 1 };
      store.put(result, email);
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(transaction.error ?? new Error('Dados alterados em outra janela. Atualize para continuar.'));
  });
}

export async function remote(email: string) {
  return api<Snapshot>('state', 'GET', undefined, undefined, email);
}

let signingOut: Promise<void> | undefined;
export async function finishLogout() {
  const email = localStorage.getItem(logoutKey);
  if (!email) return;
  if (!signingOut) signingOut = api<void>('logout', 'POST', undefined, undefined, email)
    .catch(error => {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    })
    .then(() => { localStorage.removeItem(logoutKey); })
    .finally(() => { signingOut = undefined; });
  return signingOut;
}
