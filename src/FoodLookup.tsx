import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { CatalogFood } from './food-data';

export function UsdaSearch({ query, onSelect }: { query: string; onSelect: (food: CatalogFood) => void }) {
  const [results, setResults] = useState<CatalogFood[]>([]);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function search() {
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setStatus('Consultando USDA…');
    setResults([]);
    try {
      const foods = await api<CatalogFood[]>('foods/search?' + new URLSearchParams({ q: query }), 'GET', undefined, controller.signal);
      if (controller.signal.aborted) return;
      setResults(foods);
      setStatus(foods.length ? '' : 'Nenhum resultado no USDA. Tente outro termo ou informe os valores manualmente.');
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error instanceof Error ? error.message : 'Não foi possível consultar o USDA.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <>
    <button type="button" className="button button-secondary" disabled={busy || query.length > 120} onClick={() => void search()}>
      Buscar no USDA
    </button>
    {status && <small role="status">{status}</small>}
    {results.length > 0 && <ul className="food-options" aria-label="Resultados do USDA">
      {results.map((entry) => <li key={entry.id}>
        <button type="button" className="button button-secondary" onClick={() => onSelect(entry)}>{entry.name}</button>
      </li>)}
    </ul>}
  </>;
}
