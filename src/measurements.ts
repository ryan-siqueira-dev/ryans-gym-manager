export const measures = {
  waist: 'Cintura',
  hip: 'Quadril',
  chest: 'Peito',
  abdomen: 'Abdômen',
  arm: 'Braço',
  thigh: 'Coxa',
  calf: 'Panturrilha',
} as const;

export type Measurement = { date: string } & Partial<Record<keyof typeof measures, number>>;

export function saveMeasurement(
  history: Measurement[],
  editing: string | null,
  data: FormData,
  today: string,
): Measurement[] {
  const date = String(data.get('date') ?? '');
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date || date > today) {
    throw new Error('Escolha uma data válida, hoje ou anterior.');
  }
  if (date !== editing && history.some((entry) => entry.date === date)) {
    throw new Error('Já existe uma medição nessa data. Edite-a pelo histórico.');
  }

  const measurement: Measurement = { date };
  for (const key of Object.keys(measures) as (keyof typeof measures)[]) {
    const raw = String(data.get(key) ?? '').trim();
    if (!raw) continue;
    const value = Number(raw.replace(',', '.'));
    if (!/^\d+(?:[.,]\d+)?$/.test(raw) || !Number.isFinite(value) || value <= 0) {
      throw new Error(`Informe um valor válido para ${measures[key].toLocaleLowerCase()}.`);
    }
    measurement[key] = value;
  }
  if (!Object.keys(measurement).some((key) => key !== 'date')) {
    throw new Error('Informe ao menos uma medida corporal.');
  }

  return [...history.filter((entry) => entry.date !== date && entry.date !== editing), measurement];
}
