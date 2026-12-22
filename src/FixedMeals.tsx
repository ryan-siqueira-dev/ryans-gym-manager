import { FoodRow, shiftDay } from './Diary';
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
  isToday: boolean;
  onEditMeal: (meal?: Meal, planMealId?: string, index?: number) => void;
}

function PlanEditor({ state, today, close, save }: {
  state: AppState;
  today: string;
  close: () => void;
  save: (next: AppState) => Promise<boolean>;
}) {
  const versions = state.mealPlans ?? [];
  const active = activeMealPlan(versions, today);
  const effectiveDate = active ? shiftDay(today, 1) : today;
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

export default function FixedMeals({ state, today, isToday, save, onEditMeal }: FixedMealsProps) {
  const [editingPlan, setEditingPlan] = useDraft<boolean>('view:diet:plan-open', false);
  const [savingStatus, setSavingStatus] = useState<string>();
  const [statusError, setStatusError] = useState('');
  const plan = activeMealPlan(state.mealPlans ?? [], today);
  const plannedMeals = plan?.meals ?? [];
  const todayMealsAll = state.meals.filter((meal) => meal.date === today);
  const goal = [...state.goals].filter((entry) => entry.date <= today).sort((a, b) => b.date.localeCompare(a.date))[0];
  const targets = mealTargetsForDay(plannedMeals, todayMealsAll, goal);
  const bySlot = new Map(todayMealsAll.map((meal) => [meal.planMealId, meal]));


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
    <section aria-labelledby="fixed-meals-heading">
      <div className="row between diary-heading">
        <h2 id="fixed-meals-heading">Refeições</h2>
        {isToday && <button className="button button-ghost" onClick={() => setEditingPlan(true)}>
          <Icon name="edit" size={17} /> {plannedMeals.length ? 'Editar plano' : 'Definir plano'}
        </button>}
      </div>
      <div className="surface diary-list">
        {plannedMeals.map(planned => {
          const logged = bySlot.get(planned.id);
          const actual = totals(logged ? [logged] : []);
          const target = goal && targets[planned.id];
          const status = logged?.status ?? 'open';
          const filled = Boolean(logged?.items.length);
          const busy = Boolean(savingStatus);
          return <article key={planned.id}>
            <div className="meal-title">
              <h3>{planned.name}</h3>
              <b>{display(actual.kcal)} kcal</b>
              {status === 'open' && <button className="button icon-button diary-plus" disabled={busy}
                aria-label={`Adicionar alimento em ${planned.name}`} onClick={() => onEditMeal(logged, planned.id)}><Icon name="plus" /></button>}
            </div>
            {logged?.items.map((food, index) => <FoodRow key={index} food={food}
              edit={status === 'open' && !busy ? () => onEditMeal(logged, planned.id, index) : undefined} />)}
            <div className="meal-actions">
              {status !== 'open' ? <span>{status === 'completed' ? 'Concluída' : 'Pulada'}</span>
                : <details>
                  <summary>{filled ? `C ${display(actual.carbs)} · P ${display(actual.protein)} · G ${display(actual.fat)} g` : target ? `Meta de ${display(target.kcal)} kcal` : 'Pendente'}</summary>
                  {nutrients.map(({ key, label, unit }) => <div key={key}>{label} {display(actual[key])}{target && ' / ' + display(target[key])} {unit}</div>)}
                </details>}
              <button className="button button-ghost" disabled={busy}
                onClick={() => void updateStatus(planned, status !== 'open' ? 'open' : filled ? 'completed' : 'skipped')}>
                {status !== 'open' ? 'Reabrir' : filled ? 'Concluir' : 'Pular'}
              </button>
            </div>
          </article>;
        })}
        {todayMealsAll.filter(meal => !meal.planMealId || !plannedMeals.some(p => p.id === meal.planMealId)).map(meal => {
          const actual = totals([meal]);
          return <article key={meal.id}>
            <div className="meal-title">
              <h3>{meal.name} <small>Avulsa</small></h3>
              <b>{display(actual.kcal)} kcal</b>
              <button className="button icon-button diary-plus" disabled={Boolean(savingStatus)}
                aria-label={`Adicionar alimento em ${meal.name}`} onClick={() => onEditMeal(meal)}><Icon name="plus" /></button>
            </div>
            {meal.items.map((food, index) => <FoodRow key={index} food={food} edit={() => onEditMeal(meal, undefined, index)} />)}
            <div className="meal-actions">C {display(actual.carbs)} · P {display(actual.protein)} · G {display(actual.fat)} g</div>
          </article>;
        })}
        {!plannedMeals.length && !todayMealsAll.length && <p className="muted">Nenhuma refeição neste dia. Registre uma refeição avulsa{isToday && ' ou defina seu plano'}.</p>}
      </div>
      <button className="button button-secondary standalone" disabled={Boolean(savingStatus)} onClick={() => onEditMeal()}><Icon name="plus" /> Refeição avulsa</button>
      {statusError && <p className="error" role="alert">{statusError}</p>}
    </section>
    {editingPlan && <PlanEditor state={state} today={today} save={save} close={() => setEditingPlan(false)} />}
  </>;
}
