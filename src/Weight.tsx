import { useState } from 'react';
import { dateLabel, display, number } from './core';
import type { SectionProps, WeightEntry } from './types';
import { Form, Icon, Modal } from './ui';

const shortDate = (value: string) => dateLabel(value).slice(0, 5);
const timestamp = (date: string) => Date.parse(date + 'T00:00:00Z');

function WeightChart({ history }: { history: WeightEntry[] }) {
  const first = history[0];
  const last = history[history.length - 1];
  const values = history.map((entry) => entry.kg);
  const min = Math.min(...values), max = Math.max(...values);
  const range = max - min || 1;
  const timeRange = timestamp(last.date) - timestamp(first.date);
  const points = history.map((entry) => ({
    x: 12 + (timestamp(entry.date) - timestamp(first.date)) * 296 / timeRange,
    y: max === min ? 56 : 92 - (entry.kg - min) * 72 / range,
  }));
  const line = points.map(({ x, y }) => `${x},${y}`).join(' ');
  const endpoint = points[points.length - 1];
  return <figure className="weight-chart">
    <svg viewBox="0 0 320 110" role="img" aria-label={`Evolução de ${display(first.kg)} a ${display(last.kg)} kg`}>
      <path className="chart-grid" d="M12 20h296M12 56h296M12 92h296" />
      <polygon points={`12,104 ${line} 308,104`} className="chart-fill" />
      <polyline points={line} className="chart-line" />
      <circle cx={endpoint.x} cy={endpoint.y} r="4" className="chart-marker" />
    </svg>
    <figcaption className="row between muted"><span>{shortDate(first.date)}</span><span>{shortDate(last.date)}</span></figcaption>
  </figure>;
}

export default function Weight({ today, state, save }: SectionProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const history = [...state.weights].sort((a,b) => a.date.localeCompare(b.date));
  const latest = history.at(-1);
  const current = history.find((entry) => entry.date === editing);
  async function saveWeight(data: FormData) {
    const date = String(data.get('date')), kg = number(data.get('kg'));
    if (!Number.isFinite(kg) || kg <= 0) throw new Error('Informe um peso válido em kg.');
    if (!date || date > today) throw new Error('Escolha hoje ou uma data anterior.');
    if (date !== editing && history.some((entry) => entry.date === date)) throw new Error('Já existe uma pesagem nessa data. Edite-a pelo histórico.');
    return save({ ...state, weights: [...history.filter((entry) => entry.date !== date && entry.date !== editing), { date, kg }] });
  }
  return <>
    <header className="page-heading row between">
      <div><h1>Peso</h1><p className="muted">Acompanhe sua evolução.</p></div>
      <button className="button button-primary" onClick={() => setEditing(today)}><Icon name="plus" size={18} />Registrar peso</button>
    </header>
    <section className="surface weight-hero">
      <div className="row between">
        <div><h2>Último registro</h2>{latest && <p className="weight-value">{display(latest.kg)} <span>kg</span></p>}</div>
        <span className="icon-tile"><Icon name="scale" size={24} /></span>
      </div>
      {latest ? <p className="muted">{dateLabel(latest.date)}</p> : <p className="muted">Sua primeira pesagem aparece aqui.</p>}
      {history.length > 1 && <WeightChart history={history} />}
    </section>
    <section className="section"><h2 className="section-heading">Histórico</h2>
      {history.length ? <div className="surface record-list">{[...history].reverse().map((entry) =>
        <div className="record-row row between" key={entry.date}>
          <div className="row"><span className="icon-tile"><Icon name="calendar" size={17} /></span><div><strong>{display(entry.kg)} kg</strong><p className="muted">{dateLabel(entry.date)}</p></div></div>
          <button className="button button-ghost" onClick={() => setEditing(entry.date)}><Icon name="edit" size={17} />Editar</button>
        </div>,
      )}</div> : <p className="empty-state">Nenhuma pesagem registrada.</p>}
    </section>
    {editing !== null && <Modal title="Registrar peso" close={() => setEditing(null)}>
      <Form onSave={saveWeight} onDone={() => setEditing(null)}>
        <label>Data<input name="date" type="date" defaultValue={editing} max={today} required /></label>
        <label>Peso em kg<input name="kg" inputMode="decimal" defaultValue={current?.kg} required /></label>
      </Form>
    </Modal>}
  </>;
}
