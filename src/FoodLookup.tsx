import { useEffect, useRef, useState } from 'react';
import type { DecodeHintType as BarcodeHint } from '@zxing/library';
import { api } from './api';
import type { CatalogFood } from './food-data';
import type { MacroValues } from './types';

export interface BarcodeProduct {
  name: string;
  barcode: string;
  sourceUrl: string;
  per100: MacroValues;
}

const supportedBarcodes = /^(?:[0-9]{8}|[0-9]{12,14})$/;

async function readBarcode(file: File): Promise<string> {
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ]);
  const reader = new BrowserMultiFormatReader(new Map<BarcodeHint, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_8, BarcodeFormat.EAN_13, BarcodeFormat.UPC_A, BarcodeFormat.ITF]],
    [DecodeHintType.TRY_HARDER, true],
  ]));
  const url = URL.createObjectURL(file);
  try {
    const code = (await reader.decodeFromImageUrl(url)).getText();
    if (supportedBarcodes.test(code)) return code;
  } catch {
    // The user can retry with a clearer photo or enter the digits directly.
  } finally {
    URL.revokeObjectURL(url);
  }
  throw new Error('Código de barras ilegível. Tente outra foto ou digite o código.');
}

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

export function BarcodeLookup({ onSelect }: { onSelect: (product: BarcodeProduct) => void }) {
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function lookup(value: string, photo?: File) {
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setStatus(photo ? 'Lendo código de barras…' : 'Consultando Open Food Facts…');
    try {
      if (photo) value = await readBarcode(photo);
      if (controller.signal.aborted) return;
      setCode(value);
      setStatus('Consultando Open Food Facts…');
      const product = await api<BarcodeProduct>('foods/barcode?' + new URLSearchParams({ code: value }), 'GET', undefined, controller.signal);
      if (!controller.signal.aborted) onSelect(product);
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error instanceof Error ? error.message : 'Não foi possível consultar o código.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="stack" aria-label="Consulta no Open Food Facts">
    <label className="field">
      <span>Código de barras</span>
      <input inputMode="numeric" maxLength={14} value={code} disabled={busy} onChange={(event) => {
        setCode(event.currentTarget.value.replace(/[^0-9]/g, ''));
        setStatus('');
      }} onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (!busy && supportedBarcodes.test(code)) void lookup(code);
      }} />
    </label>
    <label className="field">
      <span>Fotografar código de barras</span>
      <input type="file" accept="image/*" capture="environment" disabled={busy} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void lookup('', file);
      }} />
    </label>
    <button type="button" className="button button-secondary" disabled={busy || !supportedBarcodes.test(code)} onClick={() => void lookup(code)}>
      Buscar no Open Food Facts
    </button>
    {status && <small role="status">{status}</small>}
  </section>;
}
