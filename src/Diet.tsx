import { useEffect, useRef, useState } from 'react';
import type { AppState, BarcodeProduct, Food, FoodLabelAnalysis, Goal, MacroValues, Meal, PlannedMeal, SectionProps } from './types';
import { Form, ImportDialog, Icon, Modal } from './ui';
import { display, nutrients, number, parseImport, totals, uid } from './core';
import { api, ApiError } from './api';
import { cachedBarcodeProduct, cacheBarcodeProduct } from './barcode-cache';
import { accountKey, clearFormDrafts, useDraft } from './draft';
import { foodCatalog, type CatalogFood } from './food-data';
import { favoriteFoodKey, findFavoriteByBarcode, findFoods, scaleAvailableNutrients, scalePortion, upsertFavoriteFood } from './food-search';
import FoodLabelPhoto from './FoodLabelPhoto';
import BarcodeReader from './BarcodeReader';
import { DailySummary, DiaryDate, FoodRow } from './Diary';
import FoodPicker from './FoodPicker';
import FixedMeals from './FixedMeals';
import { activeMealPlan, otherFoodAmount, portionTargetForMeal, suggestedFoodGrams } from './meal-plan';

type DietModal = 'goal' | 'meal' | 'import' | null;

interface FoodDraft {
  id: string;
  name: string;
  grams: string;
  catalogId?: string;
  barcode?: string;
  barcodePending?: boolean;
  manualBarcode?: boolean;
  openFoodFacts?: boolean;
  fromPhoto?: boolean;
  sourceUrl?: string;
  source?: Food['source'];
  per100?: Partial<MacroValues>;
  kcal: string;
  carbs: string;
  protein: string;
  fat: string;
  needsReview: boolean;
  status: string;
}

interface NutritionEstimate extends MacroValues {
  name: string;
  confidence?: 'high' | 'medium' | 'low';
}

const macroFields: Array<{ key: keyof MacroValues; label: string; unit: string }> = nutrients;
const portionMacros = macroFields.filter(({ key }) => key !== 'kcal');
const lookingUpProduct = 'Buscando produto…';
const analyzingPhoto = 'Analisando a foto com Gemini…';

function currentGoal(goals: Goal[], today: string) {
  return [...goals]
    .filter((goal) => goal.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
}

function Field({ label, name, value, onChange, inputMode = 'decimal', required = true }: {
  label: string;
  name: string;
  value: string | number;
  onChange: (value: string) => void;
  inputMode?: 'decimal' | 'text';
  required?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        name={name}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        inputMode={inputMode}
        required={required}
        autoComplete="off"
      />
    </label>
  );
}

function MacroInputs({ values, onChange, required = true }: {
  values: Record<keyof MacroValues, string>;
  onChange: (key: keyof MacroValues, value: string) => void;
  required?: boolean;
}) {
  return (
    <div className="fields">
      {macroFields.map(({ key, label, unit }) => (
        <Field
          key={key}
          label={`${label} (${unit})`}
          name={key}
          value={values[key]}
          required={required}
          onChange={(value) => onChange(key, value)}
        />
      ))}
    </div>
  );
}

function valuesFromGoal(goal?: Partial<MacroValues>): Record<keyof MacroValues, string> {
  return Object.fromEntries(macroFields.map(({ key }) => [key, goal?.[key] === undefined ? '' : String(goal[key])])) as Record<keyof MacroValues, string>;
}

function parseMacros(values: Record<keyof MacroValues, string>, allowZero = true): MacroValues {
  const result = {} as MacroValues;
  for (const { key, label } of macroFields) {
    const amount = number(values[key]);
    if (!Number.isFinite(amount) || amount < 0 || (!allowZero && amount === 0)) {
      throw new Error(`Informe um valor válido para ${label.toLowerCase()}.`);
    }
    result[key] = amount;
  }
  return result;
}

function GoalEditor({ initial, imported, today, state, save, close }: {
  initial?: Goal | MacroValues;
  imported: boolean;
  today: string;
  state: AppState;
  save: (next: AppState) => Promise<boolean>;
  close: () => void;
}) {
  const [values, setValues] = useDraft<Record<keyof MacroValues, string>>(`diet:goal:${today}`, valuesFromGoal(initial));
  const [error, setError] = useState('');
  return (
    <Modal title={imported ? 'Revisar metas importadas' : 'Metas diárias'} close={close}>
      <Form
        action={imported ? 'Aplicar metas' : 'Salvar metas'}
        onDone={close}
        onSave={async () => {
          try {
            const nextValues = parseMacros(values, false);
            const nextGoals = [...state.goals.filter((goal) => goal.date !== today), { date: today, ...nextValues }];
            setError('');
            return save({ ...state, goals: nextGoals });
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Confira os valores informados.');
            return false;
          }
        }}
      >
        <p className="muted">Defina o que quer atingir por dia. Cada mudança fica registrada a partir de hoje.</p>
        <MacroInputs values={values} onChange={(key, value) => setValues((current) => ({ ...current, [key]: value }))} />
        {error && <p className="error" role="alert">{error}</p>}
      </Form>
    </Modal>
  );
}

function toDraft(food?: Food): FoodDraft {
  return {
    id: uid(),
    name: food?.name ?? '',
    grams: food ? String(food.grams) : '',
    catalogId: food?.catalogId,
    barcode: food?.barcode,
    source: food?.source,
    sourceUrl: food?.catalogId?.match(/^usda:[0-9]+$/) ? `https://fdc.nal.usda.gov/food-details/${food.catalogId.slice(5)}/nutrients`
      : food?.source === 'open-food-facts' && food.barcode?.match(/^(?:[0-9]{8}|[0-9]{12,14})$/) ? `https://world.openfoodfacts.org/product/${food.barcode}` : undefined,
    per100: food?.per100 ?? (food && !food.barcodePending && (food.barcode || food.catalogId?.startsWith('usda:')) ? foodPer100(food) : undefined),
    kcal: food && !food.needsReview ? String(food.kcal) : '',
    carbs: food && !food.needsReview ? String(food.carbs) : '',
    protein: food && !food.needsReview ? String(food.protein) : '',
    fat: food && !food.needsReview ? String(food.fat) : '',
    barcodePending: food?.barcodePending,
    needsReview: food?.needsReview ?? false,
    status: food?.barcodePending ? 'Consulta do produto pendente. Os valores não entram nos totais.' : food?.needsReview ? 'Confira os valores nutricionais antes de salvar.' : '',
  };
}

function toFood(draft: FoodDraft): Food {
  const grams = number(draft.grams);
  if (!draft.name.trim() || !Number.isFinite(grams) || grams <= 0) {
    throw new Error('Informe o alimento e a quantidade em gramas.');
  }
  if (draft.needsReview && !draft.barcodePending) {
    throw new Error('Atualize ou confira os valores nutricionais após mudar o alimento ou a porção.');
  }
  if (!draft.barcodePending && Object.values({ kcal: draft.kcal, carbs: draft.carbs, protein: draft.protein, fat: draft.fat }).some((value) => !value.trim())) {
    throw new Error('Selecione um alimento da tabela ou informe os valores nutricionais manualmente.');
  }
  const macros = draft.barcodePending ? emptyMacrosNumeric : parseMacros({
    kcal: draft.kcal,
    carbs: draft.carbs,
    protein: draft.protein,
    fat: draft.fat,
  });
  return {
    name: draft.name.trim(), grams, ...macros,
    ...(draft.catalogId ? { catalogId: draft.catalogId } : {}),
    ...(draft.barcode ? { barcode: draft.barcode } : {}),
    ...(draft.barcodePending ? { barcodePending: true, needsReview: true } : {}),
    ...(draft.per100 ? { per100: draft.per100 } : {}),
    ...(draft.source ? { source: draft.source } : {}),
  };
}

const emptyMacros = { kcal: '', carbs: '', protein: '', fat: '' };
// Restored drafts and offline products can still be missing nutrition data.
function previewFood(item: FoodDraft): Food {
  try { return toFood(item); } catch {
    return { name: item.name || 'Alimento incompleto', grams: number(item.grams) || 0, ...emptyMacrosNumeric, needsReview: true };
  }
}

const emptyMacrosNumeric = { kcal: 0, carbs: 0, protein: 0, fat: 0 };

function foodPer100({ kcal, carbs, protein, fat, grams, per100 }: Food): Partial<MacroValues> {
  return per100 ?? { kcal: kcal * 100 / grams, carbs: carbs * 100 / grams, protein: protein * 100 / grams, fat: fat * 100 / grams };
}

function portionFields(per100: Partial<MacroValues>, grams: number) {
  return valuesFromGoal(Number.isFinite(grams) && grams > 0 ? scaleAvailableNutrients(per100, grams) : undefined);
}

function applyCatalogFood(food: FoodDraft, entry: CatalogFood): FoodDraft {
  const grams = number(food.grams);
  const portion = Number.isFinite(grams) && grams > 0 ? scalePortion(entry.per100, grams) : null;
  return {
    ...food,
    name: entry.name,
    catalogId: entry.id,
    barcode: undefined, barcodePending: false,
    fromPhoto: undefined,
    sourceUrl: entry.sourceUrl,
    source: undefined,
    per100: entry.id.startsWith('usda:') ? entry.per100 : undefined,
    ...(portion ? valuesFromGoal(portion) : emptyMacros),
    needsReview: false,
    status: '',
  };
}

function PortionSuggestion({ food, foods, catalogFood, target, onApply }: {
  food: FoodDraft;
  foods: FoodDraft[];
  catalogFood?: CatalogFood;
  target: Partial<MacroValues>;
  onApply: (grams: number, per100: Partial<MacroValues>) => void;
}) {
  const [macro, setMacro] = useState<keyof MacroValues>('carbs');
  const label = portionMacros.find(({ key }) => key === macro)!.label.toLowerCase();
  const mealGoal = target[macro];
  const per100: Partial<MacroValues> = { ...(food.per100 ?? catalogFood?.per100) };
  const grams = number(food.grams);
  for (const { key } of macroFields) {
    const amount = number(food[key]);
    if (per100[key] === undefined && grams > 0 && amount >= 0) per100[key] = amount * 100 / grams;
  }
  const consumed = otherFoodAmount(foods, food.id, macro);
  const suggested = mealGoal === undefined ? undefined : suggestedFoodGrams(per100, macro, mealGoal, consumed);
  const portion = suggested === undefined ? undefined : Math.round(suggested * 10) / 10;

  return <div className="stack">
    <label className="field">
      <span>Macro para calcular a sugestão</span>
      <select value={macro} onChange={(event) => setMacro(event.currentTarget.value as keyof MacroValues)}>
        {portionMacros.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    {mealGoal === undefined ? <p className="muted">Informe a meta de {label} desta refeição para calcular a porção.</p>
      : portion === undefined ? <p className="muted">{per100[macro] === 0
      ? `Este alimento tem 0 g de ${label}.`
      : `Informe a quantidade de ${label} do alimento para calcular a porção.`}</p>
      : portion === 0 ? <p className="muted">O saldo de {label} desta refeição já foi coberto.</p>
      : <>
        <p><strong>{display(portion)} g de {food.name}</strong> para completar a meta de {display(mealGoal)} g de {label} desta refeição.</p>
        <p className="muted">{portionMacros.map(({ key, label }) => {
          const amount = per100[key];
          return `${label} · ${amount === undefined ? 'sem dados' : display(amount * portion / 100) + ' g'}`;
        }).join(' · ')}</p>
        <button className="button button-secondary" type="button" onClick={() => onApply(portion, per100)}>Aplicar sugestão</button>
      </>}
  </div>;
}

function MealEditor({ draftDay, initialIndex, meal, plannedMeal, portionTarget, today, state, save, close }: {
  draftDay: string;
  initialIndex?: number;
  meal?: Meal;
  plannedMeal?: PlannedMeal;
  portionTarget?: MacroValues;
  today: string;
  state: AppState;
  save: (next: AppState) => Promise<boolean>;
  close: () => void;
}) {
  const draftKey = (meal?.id ?? plannedMeal?.id ?? 'new') + (today === draftDay ? '' : ':' + today);
  const [name, setName] = useDraft<string>(`diet:meal:${draftKey}:name`, meal?.name ?? plannedMeal?.name ?? 'Café da manhã');
  const [foods, setFoods] = useDraft<FoodDraft[]>(`diet:meal:${draftKey}:foods`, () => meal?.items.map(toDraft) ?? []);
  const [manualTargets, setManualTargets] = useDraft<Record<keyof MacroValues, string>>(`diet:meal:${draftKey}:targets`, emptyMacros);
  const useManualTargets = Boolean(plannedMeal && !portionTarget);
  const suggestionTarget: Partial<MacroValues> = portionTarget ?? {};
  if (useManualTargets) {
    for (const { key } of portionMacros) {
      const amount = number(manualTargets[key]);
      if (amount >= 0) suggestionTarget[key] = amount;
    }
  }
  const deletingMeal = Boolean(meal && foods.length === 0);
  const requestIds = useRef(new Map<string, number>());
  const alive = useRef(true);
  const [error, setError] = useState('');
  const [photoFor, setPhotoFor] = useState<string>();
  const [reader, setReader] = useState<string>();
  const [view, setView] = useState<'search' | 'portion' | 'review'>(initialIndex !== undefined && foods[initialIndex] ? 'portion' : 'search');
  const [activeId, setActiveId] = useState(initialIndex === undefined ? undefined : foods[initialIndex]?.id);
  const [original, setOriginal] = useState(initialIndex === undefined ? undefined : foods[initialIndex]);
  const food = foods.find(item => item.id === activeId);
  const selected = food?.catalogId ? foodCatalog.find(entry => entry.id === food.catalogId) : undefined;
  const editing = Boolean(original);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.closest('dialog')?.scrollTo(0, 0);
    const selector = view === 'search' ? '[type=search]' : view === 'review' ? '[type=submit]' : 'input:not([type=file])';
    panel.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  }, [view]);
  const [savingFavorite, setSavingFavorite] = useState(false);
  const [favoriteNotice, setFavoriteNotice] = useState('');
  const saving = useRef(false);
  const favorites = state.favoriteFoods ?? [];
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => {
    if (!foods.some(food => [lookingUpProduct, analyzingPhoto, 'Calculando estimativa…'].includes(food.status))) return;
    setFoods((current) => current.map((food) => {
      if (![lookingUpProduct, analyzingPhoto, 'Calculando estimativa…'].includes(food.status)) return food;
      return {
        ...food,
        name: food.name || (food.barcode ? `Produto ${food.barcode}` : ''),
        status: food.status === lookingUpProduct ? 'A consulta será retomada quando houver conexão.' : '',
        barcodePending: food.status === lookingUpProduct && food.barcode ? true : food.barcodePending,
      };
    }));
  }, []);

  function invalidate(id: string) {
    requestIds.current.set(id, (requestIds.current.get(id) ?? 0) + 1);
  }

  function updateFood(id: string, key: keyof FoodDraft, value: string) {
    const pending = [analyzingPhoto, lookingUpProduct];
    const preservingRequest = key === 'grams' && pending.includes(foods.find((food) => food.id === id)?.status ?? '');
    if (!preservingRequest && key !== 'status' && key !== 'needsReview') invalidate(id);
    setFoods((current) => current.map((food) => {
      if (food.id !== id) return food;
      const priorStatus = !preservingRequest && [...pending, 'Calculando estimativa…'].includes(food.status) ? '' : food.status;
      if (key === 'name' || key === 'grams') {
        if (food[key] === value) return { ...food, status: priorStatus };
        if (key === 'name' && (food.fromPhoto || food.barcode)) return { ...food, name: value, barcodePending: false, needsReview: food.barcodePending || food.needsReview, status: priorStatus };
        if (key === 'grams' && food.barcodePending) return { ...food, grams: value };
        if (key === 'grams' && food.per100) {
          return { ...food, grams: value, ...portionFields(food.per100, number(value)), needsReview: false, status: preservingRequest ? priorStatus : '' };
        }
        if (key === 'grams' && food.catalogId) {
          const entry = foodCatalog.find(({ id }) => id === food.catalogId);
          if (entry) return { ...applyCatalogFood({ ...food, grams: value }, entry), status: preservingRequest ? priorStatus : '' };
        }
        if (key === 'grams' && !food.needsReview && number(food.grams) > 0 &&
          macroFields.every(({ key }) => number(food[key]) >= 0)) {
          const per100 = foodPer100(toFood({ ...food, name: food.name.trim() || 'Alimento' }));
          return { ...food, grams: value, per100, ...portionFields(per100, number(value)), status: '' };
        }
        const hadNutrition = Boolean(food.kcal || food.carbs || food.protein || food.fat);
        return {
          ...food,
          [key]: value,
          catalogId: undefined,
          sourceUrl: undefined,
          source: undefined,
          per100: undefined,
          status: priorStatus,
          ...(hadNutrition ? {
            ...emptyMacros,
            needsReview: true,
            status: preservingRequest ? priorStatus : 'A porção mudou. Atualize os valores nutricionais.',
          } : {}),
        };
      }
      if (key === 'kcal' || key === 'carbs' || key === 'protein' || key === 'fat') {
        const next = { ...food, [key]: value, source: undefined, sourceUrl: undefined, barcodePending: false };
        if (food.per100) {
          const grams = number(food.grams);
          const amount = value.trim() ? number(value) : NaN;
          next.per100 = { ...food.per100, [key]: grams > 0 && Number.isFinite(amount) && amount >= 0 ? amount * 100 / grams : undefined };
        }
        const complete = macroFields.every(({ key }) => next[key].trim() !== '');
        return { ...next, needsReview: !complete, status: complete ? 'Valores preenchidos para esta porção.' : priorStatus };
      }
      return { ...food, [key]: value };
    }));
  }

  async function lookupBarcode(id: string, barcode: string) {
    setReader(undefined);
    const favorite = findFavoriteByBarcode(favorites, barcode);
    if (favorite) {
      applyFavorite(id, favorite, true);
      setFoods((current) => current.map((food) => food.id === id ? { ...food, status: 'Alimento encontrado nos favoritos.' } : food));
      return;
    }

    invalidate(id);
    const cached = cachedBarcodeProduct(barcode);
    if (cached) {
      const complete = macroFields.every(({ key }) => cached.per100?.[key] !== undefined);
      setFoods((current) => current.map((food) => food.id === id ? {
        ...food, fromPhoto: undefined, barcodePending: false, catalogId: undefined, sourceUrl: undefined, name: cached.name || food.name, barcode: cached.barcode || barcode,
        manualBarcode: Object.keys(cached.per100 ?? {}).length < macroFields.length,
        openFoodFacts: true, source: 'open-food-facts', per100: cached.per100 ?? {},
        grams: food.grams.trim() || '100',
        ...portionFields(cached.per100 ?? {}, number(food.grams.trim() || '100')), needsReview: !complete,
        status: complete ? 'Produto carregado do cache. Confira os valores antes de salvar.' : 'Produto carregado do cache com dados incompletos. Complete os valores do rótulo.',
      } : food));
      return;
    }

    const requestId = requestIds.current.get(id);
    const owner = accountKey();
    setFoods((current) => current.map((food) => food.id === id ? {
      ...food,
      name: '', barcode, barcodePending: false, catalogId: undefined, manualBarcode: false, fromPhoto: undefined, openFoodFacts: false, source: undefined, sourceUrl: undefined, per100: undefined,
      ...emptyMacros, needsReview: false, status: lookingUpProduct,
    } : food));
    try {
      const product = await api<BarcodeProduct>('food-products/' + encodeURIComponent(barcode));
      if (owner !== accountKey()) return;
      cacheBarcodeProduct(product, owner);
      if (!alive.current || requestIds.current.get(id) !== requestId) return;
      const complete = macroFields.every(({ key }) => product.per100?.[key] !== undefined);
      setFoods((current) => current.map((food) => food.id === id && food.status === lookingUpProduct && food.barcode === barcode ? {
        ...food,
        name: product.name || food.name,
        catalogId: undefined,
        barcode: product.barcode || barcode,
        manualBarcode: Object.keys(product.per100).length < macroFields.length,
        openFoodFacts: true,
        source: 'open-food-facts',
        per100: product.per100 ?? {},
        grams: food.grams.trim() || '100',
        ...portionFields(product.per100 ?? {}, number(food.grams.trim() || '100')),
        needsReview: !complete,
        status: complete ? 'Confira os valores antes de salvar.' : 'Produto encontrado com dados incompletos. Complete os valores do rótulo.',
      } : food));
    } catch (reason) {
      if (!alive.current || requestIds.current.get(id) !== requestId) return;
      const message = reason instanceof ApiError ? reason.message : 'Não foi possível consultar agora.';
      const missing = reason instanceof ApiError && reason.status === 404;
      setFoods((current) => current.map((food) => food.id === id && food.status === lookingUpProduct && food.barcode === barcode ? {
        ...food,
        name: food.name || `Produto ${barcode}`,
        ...emptyMacros,
        manualBarcode: true,
        openFoodFacts: false,
        source: undefined,
        barcodePending: !missing,
        needsReview: true,
        status: missing ? `O código ${barcode} não foi encontrado. Analise a foto da tabela nutricional ou preencha os valores manualmente.` : `Código ${barcode} identificado. ${message} O produto será consultado quando houver conexão.`,
      } : food));
    }
  }

  async function analyzePhoto(id: string, image: string) {
    if (!navigator.onLine) {
      updateFood(id, 'status', 'A análise da foto exige conexão. Informe os valores do rótulo manualmente.');
      return;
    }
    invalidate(id);
    const requestId = requestIds.current.get(id);
    updateFood(id, 'status', analyzingPhoto);
    try {
      const product = await api<FoodLabelAnalysis>('food-label', 'POST', { image });
      if (!alive.current || requestIds.current.get(id) !== requestId) return;
      setPhotoFor((current) => current === id ? undefined : current);
      setFoods((current) => current.map((food) => {
        if (food.id !== id) return food;
        const grams = food.grams.trim() || '100';
        const per100 = food.barcode ? { ...food.per100, ...product.per100 } : product.per100;
        return {
          ...food,
          name: product.name || food.name,
          grams,
          catalogId: undefined,
          fromPhoto: true,
          barcodePending: false,
          sourceUrl: undefined,
          source: food.barcode ? food.source : undefined,
          per100,
          ...portionFields(per100, number(grams)),
          needsReview: false,
          status: 'Confira os dados extraídos pelo Gemini. Complete pelo rótulo os campos que ficaram em branco.',
        };
      }));
    } catch (reason) {
      if (!alive.current || requestIds.current.get(id) !== requestId) return;
      updateFood(id, 'status', reason instanceof Error ? reason.message : 'Não foi possível analisar a foto.');
    }
  }

  function applyFavorite(id: string, favorite: Food, keepPortion = false) {
    invalidate(id);

    setFoods((current) => current.map((food) => {
      if (food.id !== id) return food;
      const grams = (keepPortion && food.grams.trim()) || String(favorite.grams);
      const per100 = favorite.per100 ?? foodPer100(favorite);
      return {
        ...toDraft(favorite),
        id,
        grams,
        per100,
        ...portionFields(per100, number(grams)),
      };
    }));
  }

  async function saveFavorites(next: Food[], status: string) {
    if (saving.current) return;
    saving.current = true;
    setSavingFavorite(true);
    setError('');
    setFavoriteNotice('');
    try {
      if (await save({ ...state, favoriteFoods: next })) setFavoriteNotice(status);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível atualizar os favoritos.');
    } finally {
      saving.current = false;
      setSavingFavorite(false);
    }
  }

  async function estimate(food: FoodDraft) {
    const grams = number(food.grams);
    if (!food.name.trim() || !Number.isFinite(grams) || grams <= 0) {
      updateFood(food.id, 'status', 'Informe o alimento e a quantidade em gramas.');
      return;
    }
    if (!navigator.onLine) {
      updateFood(food.id, 'status', 'A estimativa por IA exige conexão. Use o catálogo local ou informe os valores manualmente.');
      return;
    }
    const requestId = (requestIds.current.get(food.id) ?? 0) + 1;
    requestIds.current.set(food.id, requestId);
    updateFood(food.id, 'status', 'Calculando estimativa…');
    try {
      const result = await api<NutritionEstimate>('nutrition', 'POST', { food: food.name.trim(), grams });
      if (!alive.current || requestIds.current.get(food.id) !== requestId) return;
      setFoods((current) => current.map((item) => item.id === food.id ? {
        ...item,
        name: result.name || item.name,
        source: undefined,
        sourceUrl: undefined,
        per100: undefined,
        kcal: String(result.kcal),
        carbs: String(result.carbs),
        protein: String(result.protein),
        fat: String(result.fat),
        needsReview: false,
        status: `Estimativa com confiança ${result.confidence === 'low' ? 'baixa' : result.confidence === 'high' ? 'alta' : 'média'}. Confira os valores antes de salvar.`,
      } : item));
    } catch (reason) {
      if (alive.current && requestIds.current.get(food.id) === requestId) {
        const message = reason instanceof Error ? reason.message : 'Não foi possível estimar os valores agora.';
        setFoods((current) => current.map((item) => item.id === food.id ? { ...item, status: message } : item));
      }
    }
  }

  function show(next: typeof view) {
    setReader(undefined);
    setPhotoFor(undefined);
    setFavoriteNotice('');
    setError('');
    setView(next);
  }

  function openPortion(draft: FoodDraft, existing = false) {
    setOriginal(existing ? draft : undefined);
    setActiveId(draft.id);
    if (!existing) setFoods(current => [...current, draft]);
    show('portion');
  }

  function leavePortion(discard: boolean) {
    if (!food) return;
    invalidate(food.id);
    if (discard) setFoods(current => original
      ? current.map(item => item.id === food.id ? original : item)
      : current.filter(item => item.id !== food.id));
    show(editing ? 'review' : 'search');
  }

  async function saveMeal() {
    if (saving.current) return false;
    saving.current = true;
    try {
      if (foods.some((food) => food.status === analyzingPhoto)) {
        throw new Error('Aguarde a análise da foto.');
      }
      if (meal && deletingMeal) {
        return await save({ ...state, meals: state.meals.filter((entry) => entry.id !== meal.id) });
      }
      const items = foods.map(toFood);
      if (!items.length) throw new Error('Adicione pelo menos um alimento.');
      const nextMeal: Meal = {
        id: meal?.id ?? uid(),
        date: meal?.date ?? today,
        name: name.trim(),
        items,
        ...((plannedMeal || meal?.planMealId) && {
          planMealId: plannedMeal?.id ?? meal?.planMealId,
          status: meal?.status ?? 'open',
        }),
      };
      if (!nextMeal.name) throw new Error('Informe o nome da refeição.');
      setError('');
      const nextFavorites = items.reduce((current, item) => item.barcode && !item.barcodePending && !item.needsReview ? upsertFavoriteFood(current, item) : current, favorites);
      const saved = await save({ ...state, meals: [...state.meals.filter((entry) => entry.id !== nextMeal.id), nextMeal], favoriteFoods: nextFavorites });
      if (saved) alive.current = false;
      return saved;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Confira os dados da refeição.');
      return false;
    } finally {
      saving.current = false;
    }
  }

  let validFood: Food | undefined;
  if (food && !food.barcodePending && !food.needsReview) {
    try { validFood = toFood(food); } catch { /* Incomplete portion. */ }
  }
  const favorite = validFood && favorites.some(item => favoriteFoodKey(item) === favoriteFoodKey(validFood));
  const planned = Boolean(plannedMeal || meal?.planMealId);
  const title = view === 'portion' ? editing ? 'Editar porção' : 'Adicionar alimento'
    : view === 'search' && !planned ? 'Refeição avulsa' : name;
  return <Modal title={title} close={() => { clearFormDrafts(); close(); }}>
    <div className="stack meal-editor" ref={panel}>
      {view === 'search' && <>
        {!planned && <label className="field">
          <span>Refeição</span>
          <select name="meal" value={name} onChange={(event) => setName(event.currentTarget.value)}>
            {['Café da manhã', 'Almoço', 'Lanche', 'Jantar', 'Ceia'].map((label) => <option key={label}>{label}</option>)}
          </select>
        </label>}

        {(foods.length > 0 || meal) && <button type="button" className="button button-primary review-meal" aria-live="polite" onClick={() => show('review')}>
          Ver refeição · {foods.length} {foods.length === 1 ? 'item' : 'itens'}
        </button>}
        <FoodPicker meals={state.meals} favorites={favorites}
          choose={(item, quick) => {
            const draft = toDraft(item);
            if (quick) setFoods(current => [...current, draft]);
            else openPortion(draft);
          }}
          start={(method, query) => {
            const draft = { ...toDraft(), name: query, grams: '100' };
            openPortion(draft);
            if (method === 'barcode') setReader(draft.id);
            if (method === 'photo') setPhotoFor(draft.id);
          }} />
      </>}
      {view === 'review' && <Form action={deletingMeal ? 'Excluir refeição' : 'Salvar refeição'} onSave={saveMeal} onDone={close}>
        <div>
          {foods.map(item => <FoodRow key={item.id} food={previewFood(item)} edit={() => openPortion(item, true)} />)}
        </div>
        {deletingMeal && <p className="muted">Confirme a exclusão para tirar esta refeição do diário.</p>}
        <button className="button button-secondary" type="button" onClick={() => show('search')}><Icon name="plus" /> Adicionar alimento</button>
      </Form>}
      {view === 'portion' && food && <Form keepDrafts action={editing ? 'Aplicar porção' : 'Adicionar à refeição'} onSave={async () => {
        if (saving.current || [lookingUpProduct, analyzingPhoto, 'Calculando estimativa…'].includes(food.status)) throw new Error('Aguarde a análise do alimento.');
        toFood(food);
        return true;
      }} onDone={() => leavePortion(false)}>
        <button className="button button-ghost back-food" type="button" onClick={() => leavePortion(true)}>‹ Voltar sem aplicar</button>
        {reader === food.id && <BarcodeReader onRead={barcode => void lookupBarcode(food.id, barcode)} onClose={() => setReader(undefined)} />}
        {photoFor === food.id && <FoodLabelPhoto onPhoto={image => void analyzePhoto(food.id, image)} disabled={food.status === analyzingPhoto} />}
        {selected || food.catalogId ? <h3>{food.name}</h3> :
          <Field label="Alimento" name="food" value={food.name} onChange={value => updateFood(food.id, 'name', value)} inputMode="text" />}
        <div className="portion-step">
          {[-10, 10].map(step => <button key={step} type="button" className="button button-secondary"
            aria-label={step < 0 ? 'Diminuir 10 g' : 'Aumentar 10 g'}
            onClick={() => updateFood(food.id, 'grams', String(Math.max(1, (number(food.grams) || 0) + step)))}>{step < 0 ? '−' : '+'}</button>)}
          <label><input aria-label="Quantidade em gramas" inputMode="decimal" value={food.grams} required onFocus={event => event.target.select()}
            onChange={event => updateFood(food.id, 'grams', event.currentTarget.value)} /><span>g</span></label>
        </div>
        <div className="portion-presets">
          {[50,100,150,200].map(grams => <button type="button" key={grams} className="button button-secondary"
            aria-pressed={number(food.grams) === grams} onClick={() => updateFood(food.id, 'grams', String(grams))}>{grams} g</button>)}
        </div>
        {validFood && <div className="portion-values" aria-live="polite">
          <strong>{display(validFood.kcal)} kcal</strong>
          <div className="diary-columns">{portionMacros.map(({ key, label }) => <div key={key}>{key === 'fat' ? 'Gorduras' : label}<div><b>{display(validFood[key])} g</b></div></div>)}</div>
        </div>}
        {(food.status || food.needsReview) && <p className="muted" role="status">{food.status || 'Confira os valores nutricionais antes de salvar.'}</p>}
        {food.barcodePending && food.barcode && food.status !== analyzingPhoto &&
          <button type="button" className="button button-secondary" onClick={() => void lookupBarcode(food.id, food.barcode!)}>Tentar consultar novamente</button>}
        {(food.barcode && food.openFoodFacts || food.sourceUrl || selected) && <small><a href={food.sourceUrl || (food.barcode && food.openFoodFacts ? `https://world.openfoodfacts.org/product/${food.barcode}` : selected?.sourceUrl)} target="_blank" rel="noreferrer">
          {food.barcode ? 'Fonte: Open Food Facts' : food.catalogId?.startsWith('usda:') ? 'Fonte: USDA FoodData Central' : `Fonte: ${selected?.sourceName ?? 'TBCA'}`}
        </a></small>}
        {!food.catalogId && <>
          {food.barcode && photoFor !== food.id && <button type="button" className="button button-secondary" onClick={() => setPhotoFor(food.id)}>Analisar foto da embalagem</button>}
          <details className="manual-food" open={food.fromPhoto || food.manualBarcode || !food.per100 || undefined}>
            <summary>Valores nutricionais da porção</summary>
            <MacroInputs values={food} required={false} onChange={(key, value) => updateFood(food.id, key, value)} />
            <button className="button button-ghost" type="button" disabled={!navigator.onLine || food.status === 'Calculando estimativa…'} onClick={() => void estimate(food)}>Estimar com IA</button>
          </details>
        </>}
        {plannedMeal && <details>
          <summary>Sugerir porção pelas metas</summary>
          {useManualTargets && !deletingMeal && <fieldset className="surface fields">
            <legend>Metas desta refeição para sugerir porções</legend>
            {portionMacros.map(({ key, label, unit }) => <Field
              key={key}
              label={`${label} (${unit})`}
              name={`meal-target-${key}`}
              value={manualTargets[key]}
              required={false}
              onChange={(value) => setManualTargets((current) => ({ ...current, [key]: value }))}
            />)}
          </fieldset>}
          <PortionSuggestion food={food} foods={foods} catalogFood={selected} target={suggestionTarget} onApply={(grams, per100) => {
            invalidate(food.id);
            setFoods((current) => current.map((item) => item.id === food.id ? {
              ...item, grams: String(grams), per100, ...portionFields(per100, grams),
              needsReview: false, status: 'Porção atualizada pela sugestão.',
            } : item));
          }} />
        </details>}
        {validFood && <button type="button" className="button button-secondary" disabled={savingFavorite}
          onClick={() => validFood && void saveFavorites(favorite
            ? favorites.filter(item => favoriteFoodKey(item) !== favoriteFoodKey(validFood))
            : upsertFavoriteFood(favorites, validFood), favorite ? 'Alimento removido dos favoritos.' : 'Alimento salvo nos favoritos.')}>
          {favorite ? 'Remover dos favoritos' : 'Favoritar alimento'}
        </button>}
        {editing && <button type="button" className="button button-ghost" onClick={() => {
          invalidate(food.id);
          setFoods(current => current.filter(item => item.id !== food.id));
          show(meal || foods.length > 1 ? 'review' : 'search');
        }}>Remover alimento</button>}
      </Form>}
      {favoriteNotice && <p className="muted" role="status">{favoriteNotice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Modal>;
}

export default function Diet({ state, today, save }: SectionProps) {
  const [date, setDate] = useDraft('view:diet:date', today);
  const [initialIndex, setInitialIndex] = useState<number>();
  const [modal, setModal] = useDraft<DietModal>('view:diet:modal', null);
  const [editingMealId, setEditingMealId] = useDraft<string | undefined>('view:diet:meal', undefined);
  const [editingPlannedMealId, setEditingPlannedMealId] = useDraft<string | undefined>('view:diet:planned-meal', undefined);
  const goal = currentGoal(state.goals, date);
  const mealsToday = state.meals.filter((meal) => meal.date === date);
  const plannedMeals = activeMealPlan(state.mealPlans ?? [], date)?.meals ?? [];
  const editingMeal = editingMealId ? state.meals.find((meal) => meal.id === editingMealId) : undefined;
  const editingPlannedMeal = editingPlannedMealId ? plannedMeals.find((meal) => meal.id === editingPlannedMealId) : undefined;
  const editorPortionTarget = editingPlannedMeal
    ? portionTargetForMeal(plannedMeals, mealsToday, goal, editingPlannedMeal.id)
    : undefined;
  const total = totals(mealsToday);

  function openMeal(meal?: Meal, plannedMeal?: PlannedMeal, index?: number) {
    setInitialIndex(index);
    setEditingMealId(meal?.id);
    setEditingPlannedMealId(plannedMeal?.id);
    setModal('meal');
  }

  function openGoalEditor(initial: Goal | MacroValues | undefined, imported = false) {
    setGoalEditor({ initial, imported });
    setModal('goal');
  }

  const [goalEditor, setGoalEditor] = useDraft<{ initial?: Goal | MacroValues; imported: boolean } | undefined>('view:diet:goal-editor', undefined);

  return (
    <div className="stack diary">
      <header className="row between">
        <h1>Dieta</h1>
        {date === today && <button className="button button-secondary" onClick={() => openGoalEditor(goal)}>
          <Icon name="edit" size={17} /> {goal ? 'Editar metas' : 'Definir metas'}
        </button>}
      </header>
      <DiaryDate date={date} today={today} select={setDate} />
      <DailySummary total={total} goal={goal} />
      <FixedMeals key={date} state={state} today={date} isToday={date === today} save={save} onEditMeal={(meal, id, index) =>
        openMeal(meal, plannedMeals.find(entry => entry.id === id), index)} />
      {date === today && <button className="button button-ghost" onClick={() => setModal('import')}>
        <Icon name="upload" /> Importar metas por JSON
      </button>}
      {modal === 'goal' && <GoalEditor initial={goalEditor?.initial ?? goal} imported={goalEditor?.imported ?? false} today={today} state={state} save={save} close={() => setModal(null)} />}
      {modal === 'meal' && <MealEditor draftDay={today} key={editingMeal?.id ?? editingPlannedMeal?.id ?? 'new'} meal={editingMeal} plannedMeal={editingPlannedMeal} initialIndex={initialIndex} portionTarget={editorPortionTarget} today={date} state={state} save={save} close={() => setModal(null)} />}
      {modal === 'import' && <ImportDialog close={() => setModal(null)} onReview={(source) => {
        const imported = parseImport(source, 'goals');
        setGoalEditor({ initial: imported, imported: true });
        setModal('goal');
      }} />}
    </div>
  );
}
