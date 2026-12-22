import type { AppState } from './types';

export const emptyState: AppState = { days: [], sets: [], goals: [], meals: [], weights: [], measurements: [] };
export type Conflict = { label: string; local: unknown; remote: unknown; key: string };
export type Decisions = Record<string, 'local' | 'remote'>;
type Row = Record<string, unknown>;

const names: Record<string, string> = {
  days: 'Ficha', sets: 'Treino', goals: 'Meta', meals: 'Refeição', mealPlans: 'Plano alimentar',
  favoriteFoods: 'Favorito', measurements: 'Medidas', weights: 'Peso', series: 'Série',
  load: 'Carga (kg)', reps: 'Repetições', kg: 'Peso (kg)', items: 'Alimentos', exercises: 'Exercícios',
  waist: 'Cintura', hip: 'Quadril', chest: 'Peito', abdomen: 'Abdômen', arm: 'Braço', thigh: 'Coxa', calf: 'Panturrilha',
};

function identity(group: string, row: Row, index: number) {
  switch (group) {
    case 'days': return String(row.day);
    case 'sets': return JSON.stringify([row.date, row.id]);
    case 'meals': return row.planMealId ? JSON.stringify([row.date, row.planMealId]) : String(row.id);
    case 'exercises': return String(row.id);
    case 'series': return String(index + 1);
    case 'favoriteFoods': return row.barcode ? String(row.barcode).padStart(13, '0')
      : String(row.catalogId ?? row.name).trim().toLowerCase();
    default: return String(row.date);
  }
}

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every(k => same((a as Row)[k], (b as Row)[k]));
}

// Compare both devices against their last common revision. Food items have no
// stable id, so a simultaneous edit to the same meal's item list is atomic.
export function mergeStates(base: AppState, local: AppState, remote: AppState, choices: Decisions = {}) {
  const conflicts: Conflict[] = [];
  let ordinal = 0;
  function visit(group: string, label: string, before: unknown, left: unknown, right: unknown): unknown {
    if (same(left, right) || same(before, right)) return left;
    // Independently created entries for one planned meal must share one local identity.
    if (group === 'id' && before === undefined && left && right) return left;
    if (same(before, left)) return right;
    // Series are positional. A removal can shift every following index.
    const shifted = group === 'series' && Array.isArray(before) && Array.isArray(left) && Array.isArray(right)
      && (left.length < before.length || right.length < before.length);
    if (Array.isArray(left) && Array.isArray(right) && group !== 'items' && !shifted) {
      const index = (rows: Row[]) => new Map(rows.map((row, i) => [identity(group, row, i), row]));
      const original = index(Array.isArray(before) ? before : []);
      const a = index(left), b = index(right);
      if (a.size === left.length && b.size === right.length) {
        const keys = new Set([...a.keys(), ...b.keys()]);
        return [...keys].flatMap(k => {
          const row = a.get(k) ?? b.get(k)!;
          const title = [row.name, row.date].filter(Boolean).join(' · ') || k;
          const merged = visit('row', label + ' ' + title, original.get(k), a.get(k), b.get(k));
          return merged === undefined ? [] : [merged];
        });
      }
    }
    if (left && right && typeof left === 'object' && typeof right === 'object' &&
        !Array.isArray(left) && !Array.isArray(right) && (before || group === 'row')) {
      const result: Row = {};
      for (const k of new Set([...Object.keys(left), ...Object.keys(right)])) {
        const value = visit(k, [label, names[k] ?? k].filter(Boolean).join(' · '),
          (before as Row | undefined)?.[k], (left as Row)[k], (right as Row)[k]);
        if (value !== undefined) result[k] = value;
      }
      return result;
    }
    const key = JSON.stringify([label, left, right, ordinal++]);
    if (!choices[key]) conflicts.push({ label, local: left, remote: right, key });
    return choices[key] === 'remote' ? right : left;
  }
  const state = visit('', '', base, local, remote) as AppState;
  return { state, conflicts };
}
