import { useDraft } from './draft';
import { dateLabel, display, number } from './core';
import type { SectionProps } from './types';
import { measures, saveMeasurement } from './measurements';
import { Form, Icon, Modal } from './ui';

const shortDate = (value: string) => dateLabel(value).slice(0, 5);
const timestamp = (date: string) => Date.parse(date + 'T00:00:00Z');

function ProgressChart({ history, unit }: { history: { date: string; value: number }[]; unit: string }) {
  const first = history[0];
  const last = history[history.length - 1];
  const values = history.map((entry) => entry.value);
  const min = Math.min(...values), max = Math.max(...values);
  const range = max - min || 1;
  const timeRange = timestamp(last.date) - timestamp(first.date);
  const points = history.map((entry) => ({
    x: 12 + (timestamp(entry.date) - timestamp(first.date)) * 296 / timeRange,
    y: max === min ? 56 : 92 - (entry.value - min) * 72 / range,
  }));
  const line = points.map(({ x, y }) => `${x},${y}`).join(' ');
  const endpoint = points[points.length - 1];
  return <figure className="weight-chart">
    <svg viewBox="0 0 320 110" role="img" aria-label={`Evolução de ${display(first.value)} a ${display(last.value)} ${unit}`}>
      <path className="chart-grid" d="M12 20h296M12 56h296M12 92h296" />
      <polygon points={`12,104 ${line} 308,104`} className="chart-fill" />
      <polyline points={line} className="chart-line" />
      <circle cx={endpoint.x} cy={endpoint.y} r="4" className="chart-marker" />
    </svg>
    <figcaption className="row between muted"><span>{shortDate(first.date)}</span><span>{shortDate(last.date)}</span></figcaption>
  </figure>;
}

export default function Weight(props: SectionProps) {
  const [body, setBody] = useDraft<boolean>('view:weight:measurements', false);
  return <>
    <header className="page-heading stack">
      <h1>Corpo</h1>
      <div className="segmented" role="group" aria-label="Tipo de registro">
        <button aria-pressed={!body} onClick={() => setBody(false)}>Peso</button>
        <button aria-pressed={body} onClick={() => setBody(true)}>Medidas</button>
      </div>
    </header>
    {body ? <Measurements {...props} /> : <WeighIns {...props} />}
  </>;
}

function WeighIns({ today, state, save }: SectionProps) {
  const [editing, setEditing] = useDraft<string | null>('view:weight:editing', null);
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
      <h2>Peso</h2>
      <button className="button button-primary" onClick={() => setEditing(today)}><Icon name="plus" size={18} />Registrar peso</button>
    </header>
    <section className="surface weight-hero">
      <div className="row between">
        <div><h2>Último registro</h2>{latest && <p className="weight-value">{display(latest.kg)} <span>kg</span></p>}</div>
        <span className="icon-tile"><Icon name="scale" size={24} /></span>
      </div>
      {latest ? <p className="muted">{dateLabel(latest.date)}</p> : <p className="muted">Sua primeira pesagem aparece aqui.</p>}
      {history.length > 1 && <ProgressChart unit="kg" history={history.map(({ date, kg }) => ({ date, value: kg }))} />}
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
      <WeightForm editing={editing} initial={current?.kg} today={today} onSave={saveWeight} onDone={() => setEditing(null)} />
    </Modal>}
  </>;
}

function WeightForm({ editing, initial, today, onSave, onDone }: { editing: string; initial?: number; today: string; onSave: (data: FormData) => Promise<boolean | void>; onDone: () => void }) {
  const [date, setDate] = useDraft<string>(`weight:date:${editing}`, editing);
  const [kg, setKg] = useDraft<string>(`weight:kg:${editing}`, initial === undefined ? '' : String(initial));
  return <Form onSave={onSave} onDone={onDone}>
    <label>Data<input name="date" type="date" value={date} onChange={event => setDate(event.target.value)} max={today} required /></label>
    <label>Peso em kg<input name="kg" inputMode="decimal" value={kg} onChange={event => setKg(event.target.value)} required /></label>
  </Form>;
}

type Region = keyof typeof measures;
const regions = Object.keys(measures) as Region[];

function Measurements({ today, state, save }: SectionProps) {
  const [editing, setEditing] = useDraft<string | null>('view:weight:measurement-editing', null);
  const [selected, setSelected] = useDraft<Region | undefined>('view:weight:selected-region', undefined);
  const history = [...(state.measurements ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const current = history.find(entry => entry.date === editing);
  const available = regions.filter(key => history.some(entry => entry[key] !== undefined));
  const region = selected && available.includes(selected) ? selected : available[0];
  const points = history.flatMap(entry => {
    const value = entry[region];
    return value === undefined ? [] : [{ date: entry.date, value }];
  }).reverse();
  const latest = points.at(-1);

  async function submit(data: FormData) {
    const measurements = saveMeasurement(history, current?.date ?? null, data, today);
    const saved = await save({ ...state, measurements });
    const entry = measurements.find(item => item.date === data.get('date'));
    if (saved && entry && entry[region] === undefined) {
      setSelected(regions.find(key => entry[key] !== undefined));
    }
    return saved;
  }

  return <>
    <div className="page-heading row between">
      <h2>Medidas corporais</h2>
      <button className="button button-primary" onClick={() => setEditing('new')}>
        <Icon name="plus" size={18} />Registrar
      </button>
    </div>
    {latest && <section className="surface weight-hero">
      <label>Região do corpo
        <select value={region} onChange={event => setSelected(event.target.value as Region)}>
          {available.map(key => <option key={key} value={key}>{measures[key]}</option>)}
        </select>
      </label>
      <p className="weight-value">{display(latest.value)} <span>cm</span></p>
      <p className="muted">{dateLabel(latest.date)}</p>
      {points.length > 1 && <ProgressChart history={points} unit="cm" />}
    </section>}
    <section className="section">
      <h2 className="section-heading">Histórico</h2>
      {history.length ? <div className="surface record-list">{history.map(entry =>
        <div className="record-row" key={entry.date}>
          <div className="row between">
            <strong>{dateLabel(entry.date)}</strong>
            <button className="button button-ghost" onClick={() => setEditing(entry.date)}>
              <Icon name="edit" size={17} />Editar
            </button>
          </div>
          <p className="muted">{regions.flatMap(key => {
            const value = entry[key];
            return value === undefined ? [] : [`${measures[key]} ${display(value)} cm`];
          }).join(' · ')}</p>
        </div>
      )}</div> : <p className="empty-state">Registre sua primeira medida para acompanhar a evolução em centímetros.</p>}
    </section>
    {editing !== null && <Modal title={current ? 'Editar medidas' : 'Registrar medidas'} close={() => setEditing(null)}>
      <MeasurementsForm editing={editing} current={current} today={today} onSave={submit} onDone={() => setEditing(null)} />
    </Modal>}
  </>;
}

function MeasurementsForm({ editing, current, today, onSave, onDone }: { editing: string; current?: NonNullable<SectionProps['state']['measurements']>[number]; today: string; onSave: (data: FormData) => Promise<boolean | void>; onDone: () => void }) {
  const [date, setDate] = useDraft<string>(`weight:measure-date:${editing}`, current?.date ?? today);
  const [values, setValues] = useDraft<Partial<Record<Region, number | string>>>(`weight:measure-values:${editing}`, () => Object.fromEntries(regions.flatMap(key => current?.[key] === undefined ? [] : [[key, current[key]]])));
  return <Form onSave={onSave} onDone={onDone}>
    <label>Data<input name="date" type="date" value={date} onChange={event => setDate(event.target.value)} max={today} required /></label>
    <p className="muted">Preencha apenas as regiões que mediu, em centímetros.</p>
    <div className="fields">{regions.map(key =>
      <label key={key}>{measures[key]} (cm)
        <input name={key} inputMode="decimal" value={values[key] ?? ''} onChange={event => setValues(previous => ({ ...previous, [key]: event.target.value }))} />
      </label>
    )}</div>
  </Form>;
}
