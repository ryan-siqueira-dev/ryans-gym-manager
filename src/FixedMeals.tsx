import { useState } from 'react';
import { useDraft } from './draft';
import type { AppState, Meal, PlannedMeal, PlannedMealStatus } from './types';
import { dateLabel, display, nutrients, totals, uid } from './core';
import { Form, Icon, Modal } from './ui';
import { activeMealPlan, mealTargetsForDay } from './meal-plan';

interface FixedMealsProps {
  state: AppState;
  today: string;
  save: (next: AppState) => Promise<boolean>;
  onEditMeal: (meal?: Meal, planMealId?: string) => void;
}

const nextDate = (key: string) => {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

function PlanEditor({ state, today, close, save }: {
  state: AppState;
  today: string;
  close: () => void;
  save: (next: AppState) => Promise<boolean>;
}) {
  const versions = state.mealPlans ?? [];
  const active = activeMealPlan(versions, today);
  const effectiveDate = active ? nextDate(today) : today;
  const startingMeals = activeMealPlan(versions, effectiveDate)?.meals ?? [];
  const [meals, setMeals] = useDraft<PlannedMeal[]>('diet:plan-editor', startingMeals);

  function updateMeal(id: string, name: string) {
    setMeals((current) => current.map((meal) => meal.id === id ? { ...meal, name } : meal));
  }

  function moveMeal(index: number, direction: -1 | 1) {
    setMeals((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
      return reordered;
    });
  }

  return <Modal title="Refeições fixas" close={close}>
    <Form action="Salvar plano" onDone={close} onSave={async () => {
      if (!active && !meals.length) throw new Error('Adicione ao menos uma refeição ao plano.');
      if (meals.some((meal) => !meal.name.trim())) throw new Error('Dê um nome para cada refeição.');
      const plan = { date: effectiveDate, meals: meals.map((meal) => ({ ...meal, name: meal.name.trim() })) };
      const mealPlans = [...versions.filter((entry) => entry.date !== plan.date), plan].sort((a, b) => a.date.localeCompare(b.date));
      return save({ ...state, mealPlans });
    }}>
      <p className="muted">{active ? `Alterações valem a partir de ${dateLabel(effectiveDate)}.` : 'Defina o plano que será usado a partir de hoje.'}</p>
      <div className="stack">
        {meals.map((meal, index) => <div className="between row" key={meal.id}>
          <label className="field" style={{ flex: 1 }}>
            <span>Refeição {index + 1}</span>
            <input value={meal.name} onChange={(event) => updateMeal(meal.id, event.currentTarget.value)} autoComplete="off" required />
          </label>
          <div className="row">
            <button className="button button-ghost icon-button" type="button" aria-label={`Mover ${meal.name} para cima`} disabled={index === 0} onClick={() => moveMeal(index, -1)}><span aria-hidden="true">↑</span></button>
            <button className="button button-ghost icon-button" type="button" aria-label={`Mover ${meal.name} para baixo`} disabled={index === meals.length - 1} onClick={() => moveMeal(index, 1)}><span aria-hidden="true">↓</span></button>
            <button className="button button-ghost icon-button" type="button" aria-label={`Remover ${meal.name}`} onClick={() => setMeals((current) => current.filter((entry) => entry.id !== meal.id))}><Icon name="close" /></button>
          </div>
        </div>)}
      </div>
      <button className="button button-secondary" type="button" onClick={() => setMeals((current) => [...current, { id: uid(), name: `Refeição ${current.length + 1}` }])}>
        <Icon name="plus" /> Adicionar refeição
      </button>
    </Form>
  </Modal>;
}

export default function FixedMeals({ state, today, save, onEditMeal }: FixedMealsProps) {
  const [editingPlan, setEditingPlan] = useDraft<boolean>('view:diet:plan-open', false);
  const [savingStatus, setSavingStatus] = useState<string>();
  const [statusError, setStatusError] = useState('');
  const plan = activeMealPlan(state.mealPlans ?? [], today);
  const plannedMeals = plan?.meals ?? [];
  const todayMealsAll = state.meals.filter((meal) => meal.date === today);
  const goal = [...state.goals].filter((entry) => entry.date <= today).sort((a, b) => b.date.localeCompare(a.date))[0];
  const targets = mealTargetsForDay(plannedMeals, todayMealsAll, goal);
  const bySlot = new Map(todayMealsAll.map((meal) => [meal.planMealId, meal]));
  const dayTotal = totals(todayMealsAll);

  async function updateStatus(planned: PlannedMeal, status: PlannedMealStatus) {
    const current = bySlot.get(planned.id);
    if (status === 'completed' && !current?.items.length) return;
    const updated: Meal = current
      ? { ...current, status }
      : { id: uid(), date: today, name: planned.name, items: [], planMealId: planned.id, status };
    const meals = [...state.meals.filter((meal) => meal.id !== updated.id), updated];
    setSavingStatus(planned.id);
    setStatusError('');
    try {
      if (!await save({ ...state, meals })) setStatusError('Não foi possível atualizar a refeição. Tente novamente.');
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'Não foi possível atualizar a refeição.');
    } finally {
      setSavingStatus(undefined);
    }
  }

  return <>
    <section className="section stack" aria-labelledby="fixed-meals-heading">
      <div className="section-heading between">
        <div>
          <h2 id="fixed-meals-heading">Plano de refeições</h2>
          <p className="muted">As metas do dia são divididas entre as refeições abertas.</p>
        </div>
        <button className="button button-secondary" type="button" onClick={() => setEditingPlan(true)}>
          <Icon name="edit" /> {plannedMeals.length ? 'Editar plano' : 'Definir plano'}
        </button>
      </div>
      {plannedMeals.length ? <div className="meal-list">
        {plannedMeals.map((planned) => {
          const logged = bySlot.get(planned.id);
          const actual = totals(logged ? [logged] : []);
          const target = goal ? targets[planned.id] : undefined;
          const status = logged?.status ?? 'open';
          const isClosed = status === 'completed' || status === 'skipped';
          const pending = target ? nutrients.filter(({ key }) => target[key] - actual[key] > 0.01) : [];
          return <article className="surface meal-card" key={planned.id}>
            <div className="between row">
              <div>
                <h3>{planned.name}</h3>
                {logged?.items.length ? <p>{logged.items.map((item) => `${item.name} · ${display(item.grams)} g${item.barcodePending ? ' · consulta pendente' : item.needsReview ? ' · revisar valores' : ''}`).join(', ')}</p> : null}
                <p className="muted">{status === 'skipped' ? 'Pulada' : status === 'completed' ? 'Concluída' : logged?.items.length ? 'Em andamento' : 'Pendente'}</p>
              </div>
              <div className="row">
                {!isClosed && <>
                  <button className="button button-primary" type="button" disabled={Boolean(savingStatus)} onClick={() => onEditMeal(logged, planned.id)}>{logged?.items.length ? 'Editar alimentos' : 'Registrar'}</button>
                  {logged?.items.length ? <button className="button button-ghost" type="button" disabled={Boolean(savingStatus)} onClick={() => void updateStatus(planned, 'completed')}>Concluir</button> : <button className="button button-ghost" type="button" disabled={Boolean(savingStatus)} onClick={() => void updateStatus(planned, 'skipped')}>Pular</button>}
                </>}
                {isClosed && <button className="button button-ghost" type="button" disabled={Boolean(savingStatus)} onClick={() => void updateStatus(planned, 'open')}>Reabrir</button>}
              </div>
            </div>
            <div className="meal-nutrients row muted">
              {nutrients.map(({ key, label, unit }) => <span className={`meal-nutrient meal-nutrient-${key}`} key={key}><span>{label}</span> <strong>{display(actual[key])}{target && !isClosed ? `/${display(target[key])}` : ''}</strong> {unit}{target && !isClosed ? ' consumidos/meta' : ''}</span>)}
            </div>
            {target && pending.length > 0 && <p className="muted">Faltam nesta refeição {pending.map(({ key, label, unit }) => `${display(Math.max(0, target[key] - actual[key]))} ${unit} de ${label.toLowerCase()}`).join(' · ')}.</p>}
          </article>;
        })}
      </div> : <p className="empty-state">Organize as refeições que se repetem no seu dia.</p>}
      {plannedMeals.length > 0 && !goal && <p className="muted">Defina as metas diárias para calcular os valores de cada refeição.</p>}
      {statusError && <p className="error" role="alert">{statusError}</p>}
      {goal && plannedMeals.length > 0 && plannedMeals.every((planned) => {
        const status = bySlot.get(planned.id)?.status ?? 'open';
        return status !== 'open';
      }) && <p className="muted">Saldo final {nutrients.map(({ key, label, unit }) => `${display(Math.max(0, goal[key] - dayTotal[key]))} ${unit} de ${label.toLowerCase()}`).join(' · ')}.</p>}
    </section>
    {editingPlan && <PlanEditor state={state} today={today} save={save} close={() => setEditingPlan(false)} />}
  </>;
}
