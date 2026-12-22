import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AppState, BarcodeProduct, Food, FoodLabelAnalysis, Goal, MacroValues, Meal, PlannedMeal, SectionProps } from './types';
import { Form, ImportDialog, Icon, Modal } from './ui';
import { dateLabel, display, nutrients, number, parseImport, totals, uid } from './core';
import { api, ApiError } from './api';
import { cachedBarcodeProduct, cacheBarcodeProduct } from './barcode-cache';
import { accountKey, useDraft } from './draft';
import { foodCatalog, type CatalogFood } from './food-data';
import { favoriteFoodKey, findFavoriteByBarcode, findFoods, scaleAvailableNutrients, scalePortion, upsertFavoriteFood } from './food-search';
import FoodLabelPhoto from './FoodLabelPhoto';
import BarcodeReader from './BarcodeReader';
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

function MealEditor({ meal, plannedMeal, portionTarget, today, state, save, close }: {
  meal?: Meal;
  plannedMeal?: PlannedMeal;
  portionTarget?: MacroValues;
  today: string;
  state: AppState;
  save: (next: AppState) => Promise<boolean>;
  close: () => void;
}) {
  const draftKey = meal?.id ?? plannedMeal?.id ?? 'new';
  const [name, setName] = useDraft<string>(`diet:meal:${draftKey}:name`, meal?.name ?? plannedMeal?.name ?? 'Café da manhã');
  const [foods, setFoods] = useDraft<FoodDraft[]>(`diet:meal:${draftKey}:foods`, meal?.items.length ? meal.items.map(toDraft) : [toDraft()]);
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
  const [favoritesFor, setFavoritesFor] = useState<string>();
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

  function selectCatalogFood(id: string, entry: CatalogFood) {
    invalidate(id);
    setFoods((current) => current.map((food) => food.id === id ? applyCatalogFood(food, entry) : food));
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
    setFavoritesFor(undefined);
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

  function removeFood(id: string) {
    invalidate(id);
    if (photoFor === id) setPhotoFor(undefined);
    if (reader === id) setReader(undefined);
    if (favoritesFor === id) setFavoritesFor(undefined);
    setFoods((current) => current.filter((food) => food.id !== id));
  }

  return (
    <Modal title={meal ? 'Editar refeição' : 'Registrar refeição'} close={close}>
      <Form
        action={deletingMeal ? 'Excluir refeição' : 'Salvar refeição'}
        onDone={close}
        onSave={async () => {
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
        }}
      >
        {plannedMeal || meal?.planMealId ? <p className="muted" aria-label="Refeição planejada">{name}</p> : <label className="field">
          <span>Refeição</span>
          <select name="meal" value={name} onChange={(event) => setName(event.currentTarget.value)}>
            {['Café da manhã', 'Almoço', 'Lanche', 'Jantar', 'Ceia'].map((label) => <option key={label}>{label}</option>)}
          </select>
        </label>}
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
        <div className="stack">
          {foods.map((food, index) => {
            const selected = foodCatalog.find(({ id }) => id === food.catalogId);
            const results = !selected && !food.barcode && !food.per100 && food.name.trim().length >= 2
              ? findFoods(foodCatalog, food.name) : [];
            let validFavorite: Food | undefined;
            try { if (!food.barcodePending && !food.needsReview) validFavorite = toFood(food); } catch { /* The draft is incomplete. */ }
            return (
              <fieldset className="surface stack" key={food.id}>
                <legend>Alimento {index + 1}</legend>
                {(meal || foods.length > 1) && <button className="button button-ghost" type="button" onClick={() => removeFood(food.id)} aria-label={`Remover ${food.name || `alimento ${index + 1}`}`}><Icon name="close" />Remover</button>}
                <Field label="Alimento" name={`food-${food.id}`} value={food.name} onChange={(value) => updateFood(food.id, 'name', value)} inputMode="text" />
                <div className="row">
                  <button type="button" className="button button-secondary" aria-expanded={reader === food.id} onClick={() => {
                    setPhotoFor(undefined);
                    setFavoritesFor(undefined);
                    setReader(reader === food.id ? undefined : food.id);
                  }}>Ler código de barras</button>
                  <button type="button" className="button button-secondary" aria-expanded={photoFor === food.id} disabled={!navigator.onLine} onClick={() => {
                    setReader(undefined);
                    setFavoritesFor(undefined);
                    setPhotoFor(photoFor === food.id ? undefined : food.id);
                  }}>Analisar foto da embalagem</button>
                  <button type="button" className="button button-secondary" aria-expanded={favoritesFor === food.id} onClick={() => {
                    setPhotoFor(undefined);
                    setReader(undefined);
                    setFavoritesFor(favoritesFor === food.id ? undefined : food.id);
                  }}>Favoritos</button>
                </div>
                {reader === food.id && <BarcodeReader onRead={(barcode) => void lookupBarcode(food.id, barcode)} onClose={() => setReader(undefined)} />}
                {photoFor === food.id && <FoodLabelPhoto onPhoto={(image) => void analyzePhoto(food.id, image)} disabled={food.status === analyzingPhoto} />}
                {favoritesFor === food.id && (favorites.length ? <ul className="food-options" aria-label="Alimentos favoritos">
                  {favorites.map((favorite) => <li key={favoriteFoodKey(favorite)} className="favorite-option">
                    <button type="button" className="button button-secondary" onClick={() => applyFavorite(food.id, favorite)}>{favorite.name} · {display(favorite.grams)} g</button>
                    <button type="button" className="button button-ghost" aria-label={`Remover ${favorite.name} dos favoritos`} disabled={savingFavorite} onClick={() => void saveFavorites(
                      favorites.filter((entry) => favoriteFoodKey(entry) !== favoriteFoodKey(favorite)), 'Alimento removido dos favoritos.',
                    )}>Remover</button>
                  </li>)}
                </ul> : <p className="muted">Você ainda não tem alimentos favoritos.</p>)}
                {results.length > 0 && <ul className="food-options" aria-label="Alimentos da tabela">
                  {results.map((entry) => <li key={entry.id}><button className="button button-secondary" type="button" onClick={() => selectCatalogFood(food.id, entry)}>{entry.name} · {entry.sourceName ?? 'TBCA'}</button></li>)}
                </ul>}
                <Field label="Quantidade em gramas" name={`grams-${food.id}`} value={food.grams} onChange={(value) => updateFood(food.id, 'grams', value)} />
                {plannedMeal && <PortionSuggestion food={food} foods={foods} catalogFood={selected} target={suggestionTarget} onApply={(grams, per100) => {
                  invalidate(food.id);
                  setFoods((current) => current.map((item) => item.id === food.id ? {
                    ...item, grams: String(grams), per100, ...portionFields(per100, grams),
                    needsReview: false, status: 'Porção atualizada pela sugestão.',
                  } : item));
                }} />}
                {(food.status || food.barcodePending || food.needsReview) && <p className="muted" role="status">{food.status || (food.barcodePending ? 'Consulta do produto pendente. Os valores não entram nos totais.' : 'Confira os valores nutricionais antes de salvar.')}</p>}
                {food.barcode && food.per100 && !food.barcodePending && !food.needsReview && food.kcal && (
                  <p className="muted">{macroFields.filter(({ key }) => food[key]).map(({ key, label, unit }) => `${label} ${display(number(food[key]))} ${unit}`).join(' · ')}</p>
                )}
                {food.barcodePending && food.barcode && food.status !== analyzingPhoto &&
                  <button type="button" className="button button-secondary" onClick={() => void lookupBarcode(food.id, food.barcode!)}>Tentar consultar novamente</button>}
                {(food.barcode && food.openFoodFacts || food.sourceUrl || selected) && <small><a href={food.sourceUrl || (food.barcode && food.openFoodFacts ? `https://world.openfoodfacts.org/product/${food.barcode}` : selected?.sourceUrl)} target="_blank" rel="noreferrer">
                  {food.barcode ? 'Fonte: Open Food Facts' : food.catalogId?.startsWith('usda:') ? 'Fonte: USDA FoodData Central' : `Fonte: ${selected?.sourceName ?? 'TBCA'}`}
                </a></small>}
                {food.catalogId && (selected || food.sourceUrl) ? <>
                  {food.kcal !== '' && <p className="muted" role="status">{macroFields.map(({ key, label, unit }) => `${label} ${display(Number(food[key]))} ${unit}`).join(' · ')}</p>}
                </> : <>
                  <details className="manual-food" open={food.fromPhoto || food.manualBarcode || undefined}>
                    <summary>{food.per100 ? 'Revisar valores nutricionais' : 'Informar valores manualmente'}</summary>
                    <MacroInputs values={food} required={false} onChange={(key, value) => updateFood(food.id, key, value)} />
                    <button className="button button-ghost" type="button" disabled={!navigator.onLine || food.status === 'Calculando estimativa…'} onClick={() => void estimate(food)}>Estimar com IA</button>
                  </details>
                </>}
                {validFavorite && <button type="button" className="button button-ghost" disabled={savingFavorite || food.status === analyzingPhoto}
                  onClick={() => validFavorite && void saveFavorites(upsertFavoriteFood(favorites, validFavorite), 'Alimento salvo nos favoritos.')}>
                  {food.fromPhoto ? 'Salvar produto nos favoritos' : 'Favoritar alimento'}
                </button>}
              </fieldset>
            );
          })}
        </div>
        {deletingMeal && <p className="muted">Você removeu todos os alimentos. Confirme a exclusão para tirar esta refeição do diário.</p>}
        {favoriteNotice && <p className="muted" role="status">{favoriteNotice}</p>}
        <button className="button button-ghost" type="button" onClick={() => setFoods((current) => [...current, toDraft()])}>
          <Icon name="plus" /> Adicionar alimento
        </button>
        {error && <p className="error" role="alert">{error}</p>}
      </Form>
    </Modal>
  );
}

export default function Diet({ state, today, save }: SectionProps) {
  const [modal, setModal] = useDraft<DietModal>('view:diet:modal', null);
  const [editingMealId, setEditingMealId] = useDraft<string | undefined>('view:diet:meal', undefined);
  const [editingPlannedMealId, setEditingPlannedMealId] = useDraft<string | undefined>('view:diet:planned-meal', undefined);
  const goal = currentGoal(state.goals, today);
  const mealsToday = state.meals.filter((meal) => meal.date === today);
  const meals = mealsToday.filter((meal) => !meal.planMealId);
  const plannedMeals = activeMealPlan(state.mealPlans ?? [], today)?.meals ?? [];
  const editingMeal = editingMealId ? state.meals.find((meal) => meal.id === editingMealId) : undefined;
  const editingPlannedMeal = editingPlannedMealId ? plannedMeals.find((meal) => meal.id === editingPlannedMealId) : undefined;
  const editorPortionTarget = editingPlannedMeal
    ? portionTargetForMeal(plannedMeals, mealsToday, goal, editingPlannedMeal.id)
    : undefined;
  const total = totals(mealsToday);
  const history = [...state.meals].filter((meal) => meal.date < today).sort((a, b) => b.date.localeCompare(a.date));

  function openMeal(meal?: Meal, plannedMeal?: PlannedMeal) {
    setEditingMealId(meal?.id);
    setEditingPlannedMealId(plannedMeal?.id);
    setModal('meal');
  }

  function openGoalEditor(initial: Goal | MacroValues | undefined, imported = false) {
    setGoalEditor({ initial, imported });
    setModal('goal');
  }

  const [goalEditor, setGoalEditor] = useDraft<{ initial?: Goal | MacroValues; imported: boolean } | undefined>('view:diet:goal-editor', undefined);

  const content: ReactNode = (
    <>
      <header className="page-heading">
        <h1>Dieta</h1>
        <p className="muted">{dateLabel(today)}</p>
      </header>

      <section className="surface section stack" aria-labelledby="goals-heading">
        <div className="section-heading between">
          <div>
            <h2 id="goals-heading">Metas de hoje</h2>
          </div>
          <button className="button button-secondary" type="button" onClick={() => openGoalEditor(goal)}>
            <Icon name="edit" /> {goal ? 'Editar metas' : 'Definir metas'}
          </button>
        </div>
        <div className="metrics">
          {macroFields.map(({ key, label, unit }) => {
            const target = goal?.[key];
            const consumed = total[key];
            const remaining = target === undefined ? undefined : target - consumed;
            const progress = target ? Math.min(consumed / target * 100, 100) : 0;
            return (
                <article className={`metric metric-${key}`} key={key}>
                <span className="metric-label muted">{label}</span>
                <strong className="metric-value">{display(consumed)} <small>{unit}</small></strong>
                {target === undefined ? <small className="muted">Meta não definida</small> : (
                  <>
                    <div className={`progress metric-progress metric-progress-${key}`} role="progressbar" aria-label={`Progresso de ${label.toLowerCase()}`} aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(consumed, target)}>
                      <span className="metric-indicator" style={{ width: `${progress}%` }} />
                    </div>
                    <small className="muted">
                      Meta {display(target)} {unit} · {remaining! > 0 ? `faltam ${display(remaining!)} ${unit}` : remaining! < 0 ? `${display(-remaining!)} ${unit} acima` : 'meta atingida'}
                    </small>
                  </>
                )}
              </article>
            );
          })}
        </div>
        <button className="button button-ghost" type="button" onClick={() => setModal('import')}>
          <Icon name="upload" /> Importar metas por JSON
        </button>
      </section>

      <FixedMeals state={state} today={today} save={save} onEditMeal={(meal, planMealId) => openMeal(
        meal, plannedMeals.find((plannedMeal) => plannedMeal.id === planMealId),
      )} />

      <section className="section stack" aria-labelledby="meals-heading">
        <div className="section-heading between">
          <div>
            <h2 id="meals-heading">Refeições avulsas</h2>
            <p className="muted">Adicione cada alimento e a quantidade em gramas.</p>
          </div>
          <button className="button button-primary" type="button" onClick={() => openMeal()}>
            <Icon name="plus" /> Registrar refeição
          </button>
        </div>
        {meals.length ? (
          <div className="meal-list">
            {meals.map((meal) => {
              const mealTotal = totals([meal]);
              return (
                <article className="surface meal-card" key={meal.id}>
                  <div className="between row">
                    <div>
                      <h3>{meal.name}</h3>
                      <p className="muted">{meal.items.map((item) => `${item.name} · ${display(item.grams)} g${item.barcodePending ? ' · consulta pendente' : item.needsReview ? ' · revisar valores' : ''}`).join(', ')}</p>
                    </div>
                    <button className="button button-ghost" type="button" onClick={() => openMeal(meal)} aria-label={`Editar ${meal.name}`}><Icon name="edit" /></button>
                  </div>
                  <div className="meal-nutrients row muted">
                    {macroFields.map(({ key, label, unit }) => <span className={`meal-nutrient meal-nutrient-${key}`} key={key}><span>{label}</span> <strong>{display(mealTotal[key])}</strong> {unit}</span>)}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="empty-state">Nenhuma refeição avulsa registrada hoje.</p>
        )}
      </section>

      {history.length > 0 && (
        <section className="section stack" aria-labelledby="history-heading">
          <div className="section-heading">
            <h2 id="history-heading">Histórico</h2>
            <p className="muted">Refeições registradas em dias anteriores.</p>
          </div>
          <div className="record-list">
            {history.map((meal) => (
              <article className="record-row" key={meal.id}>
                <div className="between row">
                  <div>
                    <h3>{meal.name}</h3>
                    <p className="muted">{dateLabel(meal.date)} · {meal.status === 'skipped' && 'Pulada'}{meal.items.map((item) => `${item.name} · ${display(item.grams)} g${item.barcodePending ? ' · consulta pendente' : item.needsReview ? ' · revisar valores' : ''}`).join(', ')}</p>
                  </div>
                  {meal.status !== 'skipped' && <button className="button button-ghost" type="button" onClick={() => openMeal(meal)} aria-label={`Editar ${meal.name} de ${dateLabel(meal.date)}`}><Icon name="edit" /></button>}
                </div>
                <p className="muted">{display(totals([meal]).kcal)} kcal</p>
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  );

  return (
    <div className="stack">
      {content}
      {modal === 'goal' && <GoalEditor initial={goalEditor?.initial ?? goal} imported={goalEditor?.imported ?? false} today={today} state={state} save={save} close={() => setModal(null)} />}
      {modal === 'meal' && <MealEditor key={editingMeal?.id ?? editingPlannedMeal?.id ?? 'new'} meal={editingMeal} plannedMeal={editingPlannedMeal} portionTarget={editorPortionTarget} today={today} state={state} save={save} close={() => setModal(null)} />}
      {modal === 'import' && <ImportDialog close={() => setModal(null)} onReview={(source) => {
        const imported = parseImport(source, 'goals');
        setGoalEditor({ initial: imported, imported: true });
        setModal('goal');
      }} />}
    </div>
  );
}
