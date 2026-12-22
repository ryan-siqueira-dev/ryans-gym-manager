import { useEffect, useMemo } from 'react';
import { useDraft } from './draft';
import type { Point, Period, Trend } from './performance-data';
import { exerciseOptions, exercisePoints, inPeriod, overallPerformance, summarize, weightPoints } from './performance-data';
import { dateLabel, display } from './core';
import type { SectionProps } from './types';
import { Icon } from './ui';

type View = 'overall' | 'weight' | 'loads';
type Measure = 'load' | 'volume' | 'reps';

const periods: { value: Period; label: string }[] = [
  { value: 30, label: '30 dias' },
  { value: 90, label: '90 dias' },
  { value: 'all', label: 'Tudo' },
];
const measures: { value: Measure; label: string; unit: string; detail: string }[] = [
  { value: 'load', label: 'Carga', unit: 'kg', detail: 'Maior carga registrada em cada sessão.' },
  { value: 'volume', label: 'Volume', unit: 'kg·rep', detail: 'Soma de carga × repetições nas séries com peso.' },
  { value: 'reps', label: 'Repetições', unit: 'reps', detail: 'Total de repetições nas séries registradas.' },
];

function Change({ percent, delta, unit }: { percent: number | null; delta: number | null; unit: string }) {
  if (percent === null || delta === null) return <span className="muted">Registre outra sessão para ver a evolução percentual.</span>;
  const positive = delta > 0;
  const neutral = delta === 0;
  return <span className={`performance-change ${positive ? 'is-up' : neutral ? 'is-even' : 'is-down'}`}>
    <Icon name={positive ? 'trend' : neutral ? 'calendar' : 'arrow'} size={16} />
    {percent > 0 ? '+' : ''}{display(percent)}% <span>({delta > 0 ? '+' : ''}{display(delta)} {unit})</span>
  </span>;
}

function Stat({ label, value, footnote }: { label: string; value: string; footnote?: string }) {
  return <article className="surface performance-kpi">
    <span className="muted">{label}</span>
    <strong>{value}</strong>
    {footnote && <small className="muted">{footnote}</small>}
  </article>;
}

function Chart({ points, unit, title, showBaseline = false }: { points: Point[]; unit: string; title: string; showBaseline?: boolean }) {
  const values = points.map((point) => point.value);
  const low = Math.min(...values), high = Math.max(...values);
  const pad = Math.max((high - low) * .16, Math.abs(high) * .035, .8);
  const min = showBaseline ? low - pad : Math.max(0, low - pad), max = high + pad;
  const span = max - min || 1;
  const firstDate = Date.parse(points[0].date + 'T00:00:00Z');
  const lastDate = Date.parse(points.at(-1)!.date + 'T00:00:00Z');
  const dateSpan = lastDate - firstDate;
  const coords = points.map((point) => ({
    ...point,
    x: dateSpan === 0 ? 160 : 16 + (Date.parse(point.date + 'T00:00:00Z') - firstDate) * 288 / dateSpan,
    y: 86 - (point.value - min) * 68 / span,
  }));
  const line = coords.map(({ x, y }) => `${x},${y}`).join(' ');
  const ticks = [max, min + span / 2, min];
  const baselineY = 86 + min * 68 / span;
  const formatValue = (value: number) => unit === '%' ? signedPercent(value) : `${display(value)} ${unit}`;
  return <figure className="performance-chart">
    <div className="performance-plot">
      <div className="performance-axis" aria-hidden="true">{ticks.map((tick, index) => <span key={index}>{unit === '%' ? signedPercent(tick) : display(tick)}</span>)}</div>
      <svg viewBox="0 0 320 104" role="img" aria-label={`${title} ao longo do período. ${points.length} registros`}>
        <path className="chart-grid" d="M16 18H304 M16 52H304 M16 86H304" />
        {points.length > 1 && <polygon className="chart-fill" points={`16,${showBaseline ? baselineY : 92} ${line} 304,${showBaseline ? baselineY : 92}`} />}
        {showBaseline && <line className="performance-baseline-line" x1="16" x2="304" y1={baselineY} y2={baselineY} />}
        <polyline className="chart-line" points={line} />
        {coords.map((point) => <g key={point.date}>
          <circle className="chart-marker" cx={point.x} cy={point.y} r="4"><title>{`${dateLabel(point.date)} · ${formatValue(point.value)}`}</title></circle>
        </g>)}
      </svg>
    </div>
    <figcaption className="row between muted"><span>{dateLabel(points[0].date)}</span><span>{dateLabel(points.at(-1)!.date)}</span></figcaption>
    <p className="sr-only">{points.map((point) => `${dateLabel(point.date)}: ${formatValue(point.value)}`).join('. ')}</p>
  </figure>;
}

function signedPercent(value: number) {
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${display(rounded || 0)}%`;
}

function OverallPerformance({ logs }: { logs: SectionProps['state']['sets'] }) {
  const { points, exercises } = overallPerformance(logs);
  const changes = points.map(({ date, value }) => ({ date, value: value - 100 }));
  const latest = changes.at(-1);
  const best = summarize(changes).best;
  return <section className="section stack" aria-labelledby="overall-progress-title">
    <header className="section-heading">
      <h2 id="overall-progress-title">Evolução geral do treino</h2>
      <p className="muted">Variação média dos exercícios em relação ao início do período.</p>
    </header>
    {latest && best ? <>
      <div className="surface performance-summary">
        <span className="muted">Variação geral no período</span>
        <strong>{signedPercent(latest.value)}</strong>
        <small className="muted">{dateLabel(changes[0].date)} a {dateLabel(latest.date)}</small>
      </div>
      <div className="surface"><Chart points={changes} unit="%" title="Evolução geral do treino" showBaseline /></div>
      <div className="performance-kpis">
        <Stat label="Exercícios comparados" value={String(exercises)} />
        <Stat label="Melhor resultado" value={signedPercent(best.value)} footnote={dateLabel(best.date)} />
        <Stat label="Dias com registros" value={String(changes.length)} />
      </div>
      <details className="surface">
        <summary>Como o gráfico é calculado</summary>
        <p>Cada exercício começa em 0% e tem o mesmo peso na média. A comparação usa a maior carga de cada dia ou o total de repetições nos exercícios feitos só com peso corporal. Cada exercício precisa de pelo menos dois dias comparáveis. Entre registros, vale o último resultado disponível.</p>
      </details>
    </> : <p className="empty-state">Registre o mesmo exercício em pelo menos dois dias do período para ver sua evolução geral.</p>}
  </section>;
}

function PeriodPicker({ period, onChange }: { period: Period; onChange: (value: Period) => void }) {
  return <div className="segmented" aria-label="Período">
    {periods.map(({ value, label }) => <button key={label} type="button" aria-pressed={period === value} onClick={() => onChange(value)}>{label}</button>)}
  </div>;
}

export default function Performance({ state, today }: SectionProps) {
  const [view, setView] = useDraft<View>('view:performance:mode', 'overall');
  const [period, setPeriod] = useDraft<Period>('view:performance:period', 30);
  const options = useMemo(() => exerciseOptions(state.sets), [state.sets]);
  const [selectedExercise, setSelectedExercise] = useDraft('view:performance:exercise', '');
  const [measure, setMeasure] = useDraft<Measure>('view:performance:measure', 'load');
  const exerciseKey = options.some((option) => option.key === selectedExercise) ? selectedExercise : options[0]?.key ?? '';

  useEffect(() => {
    if (exerciseKey && measure === 'load' && exercisePoints(state.sets, exerciseKey).load.length === 0) {
      setMeasure('reps');
    }
  }, [exerciseKey, measure, state.sets]);

  const weights = inPeriod(state.weights, period, today);
  const weightSeries = weightPoints(weights);
  const weightTrend = summarize(weightSeries);
  const selected = measures.find((entry) => entry.value === measure)!;
  const trainingLogs = inPeriod(state.sets, period, today);
  const training = exerciseKey ? exercisePoints(trainingLogs, exerciseKey) : null;
  const points = training ? (measure === 'volume' ? training.volume.filter((point) => point.value > 0) : training[measure]) : [];
  const trend = summarize(points);
  const selectedOption = options.find((entry) => entry.key === exerciseKey);

  return <div className="performance-page">
    <header className="page-heading">
      <h1>Desempenho</h1>
      <p className="muted">Veja o que mudou com seus registros.</p>
    </header>

    <div className="performance-controls">
      <div className="segmented" role="group" aria-label="Tipo de desempenho">
        <button type="button" aria-pressed={view === 'overall'} onClick={() => setView('overall')}><Icon name="trend" size={17} />Geral</button>
        <button type="button" aria-pressed={view === 'weight'} onClick={() => setView('weight')}><Icon name="scale" size={17} />Peso corporal</button>
        <button type="button" aria-pressed={view === 'loads'} onClick={() => setView('loads')}><Icon name="dumbbell" size={17} />Cargas</button>
      </div>
      <PeriodPicker period={period} onChange={setPeriod} />
    </div>

    {view === 'overall' ? <OverallPerformance logs={trainingLogs} /> : view === 'weight' ? <section className="section stack" aria-labelledby="weight-progress-title">
      <div className="section-heading row between">
        <div><h2 id="weight-progress-title">Evolução do peso</h2><p className="muted">A variação compara a primeira e a última pesagem dentro do período.</p></div>
        <span className="icon-tile"><Icon name="scale" /></span>
      </div>
      {weightTrend.latest ? <>
        <div className="surface performance-summary">
          <span className="muted">Peso mais recente</span>
          <strong>{display(weightTrend.latest.value)} <small>kg</small></strong>
          <Change percent={weightTrend.percent} delta={weightTrend.delta} unit="kg" />
          <small className="muted performance-baseline">{dateLabel(weightTrend.first!.date)} a {dateLabel(weightTrend.latest.date)}</small>
        </div>
        {weightSeries.length > 1 && <div className="surface"><Chart points={weightSeries} unit="kg" title="Peso corporal" /></div>}
        {weightSeries.length === 1 && <div className="surface"><p className="muted">Com mais uma pesagem, o gráfico mostrará sua evolução.</p></div>}
        <div className="performance-kpis">
          <Stat label="Primeira pesagem" value={`${display(weightTrend.first!.value)} kg`} footnote={dateLabel(weightTrend.first!.date)} />
          <Stat label="Maior pesagem" value={`${display(weightTrend.best!.value)} kg`} footnote={dateLabel(weightTrend.best!.date)} />
          <Stat label="Pesagens no período" value={String(weightTrend.count)} />
        </div>
        <div className="surface record-list" aria-label="Pesagens do período">
          {[...weightSeries].reverse().map((point, index, all) => {
            const previous = all[index + 1];
            return <div className="record-row row between" key={point.date}>
              <div><strong>{display(point.value)} kg</strong><p className="muted">{dateLabel(point.date)}</p></div>
              {previous ? <Change percent={((point.value - previous.value) / previous.value) * 100} delta={point.value - previous.value} unit="kg" /> : <span className="muted">Primeiro registro</span>}
            </div>;
          })}
        </div>
      </> : <div className="empty-state">Ainda não há pesagens neste período. Registre seu peso na aba Peso para acompanhar a evolução.</div>}
    </section> : <section className="section stack" aria-labelledby="load-progress-title">
      <div className="section-heading"><h2 id="load-progress-title">Progresso no treino</h2><p className="muted">Compare suas sessões por exercício.</p></div>
      {options.length ? <>
        <label className="performance-exercise">Exercício
          <select value={exerciseKey} onChange={(event) => setSelectedExercise(event.currentTarget.value)}>
            {options.map((option) => <option value={option.key} key={option.key}>{option.name}</option>)}
          </select>
        </label>
        <p className="muted">{selected.detail}</p>
        <div className="segmented measure-picker" aria-label="Métrica do exercício">
          {measures.map(({ value, label }) => <button type="button" key={value} aria-pressed={measure === value} onClick={() => setMeasure(value)}>{label}</button>)}
        </div>
        {training && points.length ? <>
          <div className="surface performance-summary">
            <span className="muted">{selected.label} mais recente</span>
            <strong>{display(trend.latest!.value)} <small>{selected.unit}</small></strong>
            <Change percent={trend.percent} delta={trend.delta} unit={selected.unit} />
            {trend.first && trend.latest && <small className="muted performance-baseline">{dateLabel(trend.first.date)} a {dateLabel(trend.latest.date)}</small>}
          </div>
          {points.length > 1 && <div className="surface"><Chart points={points} unit={selected.unit} title={`${selected.label} em ${selectedOption?.name ?? 'exercício'}`} /></div>}
          {points.length === 1 && <div className="surface"><p className="muted">Com outra sessão registrada, o gráfico mostrará sua evolução.</p></div>}
          {measure === 'load' ? <div className="performance-kpis">
            <Stat label="Primeira carga" value={`${display(trend.first!.value)} kg`} footnote={dateLabel(trend.first!.date)} />
            <Stat label="Maior carga" value={`${display(trend.best!.value)} kg`} footnote={dateLabel(trend.best!.date)} />
            <Stat label="Sessões com carga" value={String(trend.count)} />
          </div> : <div className="performance-kpis">
            <Stat label="Dias com registro" value={String(training.sessions)} />
            <Stat label="Séries registradas" value={String(training.sets)} />
            {measure === 'volume' && <Stat label="Sessões com carga" value={String(training.volume.filter((point) => point.value > 0).length)} />}
            <Stat label="Total no período" value={`${display(points.reduce((sum, point) => sum + point.value, 0))} ${selected.unit}`} />
            <Stat label="Média por sessão" value={`${display(points.reduce((sum, point) => sum + point.value, 0) / points.length)} ${selected.unit}`} />
          </div>}
          <div className="surface record-list" aria-label="Sessões do período">
            {[...points].reverse().map((point, index, all) => {
              const previous = all[index + 1];
              return <div className="record-row row between" key={point.date}>
                <div><strong>{display(point.value)} {selected.unit}</strong><p className="muted">{dateLabel(point.date)}</p></div>
                {previous ? <Change percent={previous.value ? ((point.value - previous.value) / previous.value) * 100 : null} delta={point.value - previous.value} unit={selected.unit} /> : <span className="muted">Primeira sessão</span>}
              </div>;
            })}
          </div>
        </> : <div className="empty-state">{measure === 'load' ? 'Não há cargas registradas para este exercício no período. Registre séries com peso na aba Treino.' : measure === 'volume' ? 'Não há sessões com carga neste período. Se treinou sem peso adicional, acompanhe o progresso em Repetições.' : 'Não há sessões registradas para este exercício no período.'}</div>}
      </> : <div className="empty-state">Registre um treino com pelo menos um exercício na aba Treino para ver seu desempenho.</div>}
    </section>}
  </div>;
}
