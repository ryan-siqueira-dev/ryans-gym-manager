import type { Food, MacroValues } from './types';
import { display, nutrients } from './core';
import { Icon } from './ui';

export function shiftDay(key: string, days: number) {
  const date = new Date(key + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function DiaryDate({ date, today, select }: { date: string; today: string; select: (date: string) => void }) {
  const current = today === date;
  const label = new Date(date + 'T12:00:00Z').toLocaleDateString('pt-BR', {
    timeZone: 'UTC', day: 'numeric', month: 'short', year: current ? undefined : 'numeric',
  });
  return <div className="diary-date">
    <button className="button button-ghost icon-button" aria-label="Dia anterior" onClick={() => select(shiftDay(date, -1))}><Icon name="chevron" /></button>
    <label>
      <Icon name="calendar" size={17} />{current && 'Hoje, '}{label}
      <input type="date" aria-label="Selecionar data" value={date} max={today}
        onChange={event => {
          const next = event.currentTarget.value;
          if (next && next <= today && event.currentTarget.validity.valid) select(next);
        }} />
    </label>
    <button className="button button-ghost icon-button" aria-label="Próximo dia" disabled={current} onClick={() => select(shiftDay(date, 1))}><Icon name="chevron" /></button>
    {!current && <button className="button button-ghost" onClick={() => select(today)}>Hoje</button>}
  </div>;
}

export function DailySummary({ total, goal }: { total: MacroValues; goal?: MacroValues }) {
  const balance = goal ? goal.kcal - total.kcal : 0;
  return <section className="surface diary-summary" aria-label="Resumo do dia">
    <div className="diary-columns">
      <div>Consumidas<strong>{display(total.kcal)}</strong></div>
      <div>Meta (kcal)<strong>{goal ? display(goal.kcal) : '—'}</strong></div>
      <div>{balance < 0 ? 'Acima' : 'Restam'}<strong>{goal ? display(Math.abs(balance)) : '—'}</strong></div>
    </div>
    {goal && goal.kcal > 0 && <progress aria-label="Calorias consumidas" value={total.kcal} max={goal.kcal} />}
    <div className="diary-columns diary-macros">
      {nutrients.slice(1).map(({ key, label }) => <div className={'metric-' + key} key={key}>
        {key === 'fat' ? 'Gorduras' : label}
        <div><b>{display(total[key])}</b>{goal && ' / ' + display(goal[key])} g</div>
        {goal && goal[key] > 0 && <progress aria-label={label} value={total[key]} max={goal[key]} />}
      </div>)}
    </div>
  </section>;
}

export function FoodRow({ food, edit }: { food: Food; edit?: () => void }) {
  const content = <><span>{food.name}{food.barcodePending ? ' · Consulta pendente' : food.needsReview && ' · Revisar valores'}</span><span>{display(food.grams)} g</span><b>{food.needsReview || food.barcodePending ? '—' : display(food.kcal) + ' kcal'}</b></>;
  return edit ? <button type="button" className="food-line" onClick={edit}>{content}</button>
    : <div className="food-line">{content}</div>;
}
