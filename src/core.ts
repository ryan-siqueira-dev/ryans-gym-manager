import type { Exercise, MacroValues } from './types';

export const nutrients: { key: keyof MacroValues; label: string; unit: string }[] = [
  { key: 'kcal', label: 'Calorias', unit: 'kcal' },
  { key: 'carbs', label: 'Carboidratos', unit: 'g' },
  { key: 'protein', label: 'Proteínas', unit: 'g' },
  { key: 'fat', label: 'Lipídios', unit: 'g' },
];

export function dateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

export function weekday(key: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    throw new Error('Informe uma data válida no formato AAAA-MM-DD.');
  }
  const date = new Date(`${key}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== key) {
    throw new Error('Informe uma data válida no formato AAAA-MM-DD.');
  }
  return date.getUTCDay();
}

export function number(value: unknown) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value !== 'string') return Number.NaN;
  const normalized = value.trim().replace(/\s/g, '');
  if (!normalized) return Number.NaN;
  const decimal = normalized.includes(',')
    ? normalized.replace(/\./g, '').replace(',', '.')
    : normalized;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(decimal)) return Number.NaN;
  const parsed = Number(decimal);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function totals(meals: readonly { items: readonly MacroValues[] }[]): MacroValues {
  const total: MacroValues = { kcal: 0, carbs: 0, protein: 0, fat: 0 };
  for (const meal of meals) {
    for (const item of meal.items) {
      for (const { key } of nutrients) total[key] += item[key];
    }
  }
  return total;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text.trim());
  } catch {
    throw new Error('O arquivo contém JSON inválido.');
  }
}

type WorkoutImport = { days: { day: number; exercises: Omit<Exercise, 'id'>[] }[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export const dayNames = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
function normalizeDayName(name: string) {
  return name.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/-feira$/, '');
}

const portugueseWeek = dayNames.map(normalizeDayName);

function normalizeWorkoutDay(entry: unknown) {
  if (!isRecord(entry) || typeof entry.dia !== 'string') {
    throw new Error('Informe o dia da semana de cada treino.');
  }
  const day = portugueseWeek.indexOf(normalizeDayName(entry.dia));
  if (day < 0) throw new Error(`Dia da semana desconhecido: ${entry.dia}.`);
  const restDay = typeof entry.tipo === 'string' && entry.tipo.trim().toLowerCase() === 'descanso';
  if (restDay && entry.descanso === false) {
    throw new Error(`Indique se ${entry.dia} é dia de descanso ou de treino.`);
  }
  if (entry.descanso === true || restDay) {
    if (entry.exercicios !== undefined && (!Array.isArray(entry.exercicios) || entry.exercicios.length)) {
      throw new Error(`Remova os exercícios do dia de descanso (${entry.dia}).`);
    }
    return { day, exercises: [], rest: true };
  }
  const exercises = Array.isArray(entry.exercicios) ? entry.exercicios.map((exercise: unknown) => {
    if (!isRecord(exercise)) return exercise;
    const repetitions = exercise.repeticoes;
    let reps = repetitions;
    if (isRecord(repetitions)) {
      const { min, max } = repetitions;
      if (typeof min !== 'number' || typeof max !== 'number' || !Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max > 500 || max < min) {
        throw new Error('Informe um intervalo válido de repetições.');
      }
      reps = min === max ? min : `${min}–${max}`;
    }
    return { name: exercise.nome, sets: exercise.series, reps };
  }) : undefined;
  return { day, exercises };
}

function workoutEnvelope(value: unknown): unknown {
  if (Array.isArray(value)) {
    return isRecord(value[0]) && 'day' in value[0] ? { days: value } : { semana: value };
  } else if (isRecord(value) && !('days' in value || 'semana' in value || 'treinos' in value)) {
    if ('dia' in value) return { semana: [value] };
    if ('day' in value) return { days: [value] };
  }
  return value;
}

function parseWorkout(input: unknown): WorkoutImport {
  const value = workoutEnvelope(input);
  const localized = isRecord(value) && !('days' in value);
  let entries = isRecord(value) ? value.days : undefined;
  if (localized && Array.isArray(value.semana)) {
    entries = value.semana.map(normalizeWorkoutDay);
  } else if (localized && Array.isArray(value.treinos) && value.treinos.length) {
    const week = value.treinos.map(normalizeWorkoutDay);
    if (value.descanso !== undefined) {
      if (!isRecord(value.descanso) || (value.descanso.dias !== undefined && !Array.isArray(value.descanso.dias))) {
        throw new Error('Informe os dias de descanso em uma lista.');
      }
      for (const dia of value.descanso.dias ?? []) {
        week.push(normalizeWorkoutDay({ dia, descanso: true }));
      }
    }
    entries = week;
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('A ficha precisa incluir pelo menos um dia com exercícios.');
  }
  const seenDays = new Set();
  const days = entries.map((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.day !== 'number' || !Number.isInteger(entry.day) || entry.day < 0 || entry.day > 6) {
      throw new Error('Cada dia deve usar um número de 0 (domingo) a 6 (sábado).');
    }
    if (seenDays.has(entry.day)) throw new Error('Cada dia da semana pode aparecer uma vez na ficha.');
    seenDays.add(entry.day);
    if (localized && entry.rest === true) return { day: entry.day, exercises: [] };
    if (!Array.isArray(entry.exercises) || entry.exercises.length === 0) {
      throw new Error('Cada dia precisa ter pelo menos um exercício.');
    }
    const exercises = entry.exercises.map((exercise: unknown) => {
      if (!isRecord(exercise)) throw new Error('Informe os dados de cada exercício.');
      const name = typeof exercise?.name === 'string' ? exercise.name.trim() : '';
      if (!name || name.length > 100) throw new Error('Cada exercício precisa ter um nome de até 100 caracteres.');
      if (typeof exercise.sets !== 'number' || !Number.isInteger(exercise.sets) || exercise.sets < 1 || exercise.sets > 30) {
        throw new Error(`Informe de 1 a 30 séries para ${name}.`);
      }
      const repsValid = typeof exercise.reps === 'number' && Number.isInteger(exercise.reps) && exercise.reps > 0 && exercise.reps <= 500;
      const rangeValid = typeof exercise.reps === 'string' && /^\d{1,3}(?:\s*[-–]\s*\d{1,3})?$/.test(exercise.reps.trim());
      if (!repsValid && !rangeValid) throw new Error(`Informe as repetições planejadas para ${name}.`);
      return { name, sets: exercise.sets, reps: exercise.reps as string | number };
    });
    return { day: entry.day, exercises };
  });
  return { days };
}

export function parseWorkoutFiles(files: readonly { name: string; text: string }[]): WorkoutImport {
  if (!files.length) throw new Error('Selecione pelo menos um arquivo .json.');
  const sources = new Map<number, string>();
  const days: WorkoutImport['days'] = [];
  for (const file of files) {
    try {
      const workout = parseImport(file.text, 'workout');
      for (const entry of workout.days) {
        const previous = sources.get(entry.day);
        if (previous !== undefined) {
          const day = dayNames[entry.day];
          throw new Error(`${day} já aparece em ${previous}. Cada dia pode aparecer uma vez.`);
        }
        sources.set(entry.day, file.name);
        days.push(entry);
      }
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      throw new Error(`${file.name}: ${error.message}`);
    }
  }
  return { days };
}

function parseGoals(value: unknown): MacroValues {
  if (!isRecord(value)) {
    throw new Error('As metas precisam incluir calorias, carboidratos, proteínas e lipídios.');
  }
  const macros = value.macronutrientes_diarios_aproximados_g;
  const goals = !nutrients.some(({ key }) => key in value) && isRecord(macros)
    ? { kcal: value.calorias_diarias_kcal, carbs: macros.carboidratos, protein: macros.proteinas, fat: macros.gorduras }
    : value;
  const result: MacroValues = { kcal: 0, carbs: 0, protein: 0, fat: 0 };
  for (const { key, label } of nutrients) {
    const amount = Number(goals[key]);
    const max = key === 'kcal' ? 10000 : 1000;
    if (!Number.isFinite(amount) || amount <= 0 || amount > max) {
      throw new Error(`Informe uma meta válida de ${label.toLowerCase()}.`);
    }
    result[key] = amount;
  }
  return result;
}

export function parseImport(text: string, kind: 'workout'): WorkoutImport;
export function parseImport(text: string, kind: 'goals'): MacroValues;
export function parseImport(text: string, kind: 'workout' | 'goals'): WorkoutImport | MacroValues {
  const value = parseJson(text);
  if (kind === 'workout') return parseWorkout(value);
  if (kind === 'goals') return parseGoals(value);
  throw new Error('Tipo de importação desconhecido.');
}


const format = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
export const display = (value: number) => format.format(value);
export const dateLabel = (key: string) => key.split('-').reverse().join('/');

export function uid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}
