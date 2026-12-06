import type { Series, WeightEntry, WorkoutLog } from './types';

export interface Point {
  date: string;
  value: number;
}

export type Period = 30 | 90 | 'all';

export interface Trend {
  first: Point | null;
  latest: Point | null;
  best: Point | null;
  delta: number | null;
  percent: number | null;
  count: number;
}

export interface ExerciseOptions {
  key: string;
  name: string;
}

export interface ExercisePerformance {
  load: Point[];
  volume: Point[];
  reps: Point[];
  sessions: number;
  sets: number;
}

function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function ascending<T extends { date: string }>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => a.date.localeCompare(b.date));
}

function aggregateSeries(series: readonly Series[]) {
  return series.reduce<{ load: number | null; volume: number; reps: number }>((day, item) => {
    const reps = Number.isFinite(item.reps) && item.reps > 0 ? item.reps : 0;
    day.reps += reps;
    if (Number.isFinite(item.load) && item.load !== null && item.load > 0) {
      day.load = Math.max(day.load ?? 0, item.load);
      day.volume += item.load * reps;
    }
    return day;
  }, { load: null as number | null, volume: 0, reps: 0 });
}

export function weightPoints(entries: readonly WeightEntry[]): Point[] {
  const byDate = new Map<string, Point>();
  for (const entry of ascending(entries)) {
    if (Number.isFinite(entry.kg) && entry.kg > 0) {
      byDate.set(entry.date, { date: entry.date, value: entry.kg });
    }
  }
  return [...byDate.values()];
}

export function exerciseOptions(logs: readonly WorkoutLog[]): ExerciseOptions[] {
  const names = new Map<string, string>();
  for (const log of logs) {
    const key = normalizeName(log.name);
    if (key && !names.has(key)) names.set(key, log.name.trim());
  }
  return [...names].map(([key, name]) => ({ key, name }));
}

export function exercisePoints(logs: readonly WorkoutLog[], key: string): ExercisePerformance {
  const target = normalizeName(key);
  const entries = ascending(logs.filter((log) => normalizeName(log.name) === target));
  const byDate = new Map<string, ReturnType<typeof aggregateSeries>>();
  let sets = 0;
  for (const entry of entries) {
    sets += entry.series.length;
    const current = byDate.get(entry.date) ?? { load: null, volume: 0, reps: 0 };
    const day = aggregateSeries(entry.series);
    current.load = day.load === null ? current.load : Math.max(current.load ?? 0, day.load);
    current.volume += day.volume;
    current.reps += day.reps;
    byDate.set(entry.date, current);
  }
  const days = [...byDate].sort(([dateA], [dateB]) => dateA.localeCompare(dateB));
  return {
    load: days.flatMap(([date, values]) => values.load === null ? [] : [{ date, value: values.load }]),
    volume: days.map(([date, values]) => ({ date, value: values.volume })),
    reps: days.map(([date, values]) => ({ date, value: values.reps })),
    sessions: days.length,
    sets,
  };
}

function dateNumber(date: string): number {
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date
    ? timestamp
    : Number.NaN;
}

export function overallPerformance(logs: readonly WorkoutLog[]): { points: Point[]; exercises: number } {
  const cohort: Point[][] = [];

  for (const { key } of exerciseOptions(logs)) {
    const metrics = exercisePoints(logs, key);
    const weighted = metrics.load.filter((point) => Number.isFinite(point.value) && point.value > 0);
    const bodyweight = metrics.reps.filter((point) => Number.isFinite(point.value) && point.value > 0);
    const source = weighted.length >= 2
      ? weighted
      : weighted.length === 0
        ? bodyweight
        : [];
    if (source.length < 2 || source[0].value <= 0) continue;
    cohort.push(source.map(({ date, value }) => ({ date, value: value / source[0].value * 100 })));
  }

  const changesByDate = new Map<string, number>();
  for (const series of cohort) {
    let previous = 100;
    for (const point of series) {
      const change = point.value - previous;
      changesByDate.set(point.date, (changesByDate.get(point.date) ?? 0) + change);
      previous = point.value;
    }
  }

  let total = cohort.length * 100;
  const points = [...changesByDate]
    .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
    .map(([date, change]) => {
      total += change;
      return { date, value: total / cohort.length };
    })
    .filter(({ value }) => Number.isFinite(value));

  return { points, exercises: cohort.length };
}

export function inPeriod<T extends { date: string }>(
  records: readonly T[],
  period: Period,
  today: string,
): T[] {
  const todayTimestamp = dateNumber(today);
  if (!Number.isFinite(todayTimestamp)) return [];
  const cutoff = period === 'all'
    ? Number.NEGATIVE_INFINITY
    : todayTimestamp - (period - 1) * 86_400_000;
  return ascending(records).filter((entry) => {
    const date = dateNumber(entry.date);
    return Number.isFinite(date) && date >= cutoff && date <= todayTimestamp;
  });
}

export function summarize(points: readonly Point[]): Trend {
  const sorted = ascending(points.filter((point) => Number.isFinite(point.value)));
  const first = sorted[0] ?? null;
  const latest = sorted.at(-1) ?? null;
  const best = sorted.reduce<Point | null>((highest, point) =>
    highest === null || point.value >= highest.value ? point : highest, null);
  const comparable = sorted.length >= 2 && first!.value !== 0;
  const delta = comparable ? latest!.value - first!.value : null;
  return {
    first,
    latest,
    best,
    delta,
    percent: comparable ? (delta! / first!.value) * 100 : null,
    count: sorted.length,
  };
}
