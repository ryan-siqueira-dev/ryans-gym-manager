import { useDraft } from './draft';
import type { AppState, Exercise, SectionProps, Series, WorkoutDay } from './types';
import { dateLabel, display, number, dayNames, parseWorkoutFiles, uid, weekday } from './core';
import { Form, Icon, ImportDialog, Modal } from './ui';


type ExerciseDraft = Exercise;

function seriesSummary(series: Series[]) {
  return series.map(({ reps, load }) => (
    load === null ? `${reps} rep. (sem carga registrada)` : `${reps} rep. × ${display(load)} kg`
  )).join(' · ');
}

function recordFor(state: AppState, exercise: Exercise, today: string) {
  const current = state.sets.find((entry) => entry.date === today && entry.id === exercise.id);
  const previous = state.sets
    .filter((entry) => entry.date < today && entry.name.toLocaleLowerCase() === exercise.name.toLocaleLowerCase())
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return { current, previous };
}

function ExerciseEditor({
  day,
  exercises,
  state,
  save,
  close,
}: {
  day: number;
  exercises: Exercise[];
  state: AppState;
  save: SectionProps['save'];
  close: () => void;
}) {
  const [drafts, setDrafts] = useDraft<ExerciseDraft[]>(`workout:editor:${day}`, () =>
    exercises.map((exercise) => ({ ...exercise })),
  );

  function update(index: number, patch: Partial<ExerciseDraft>) {
    setDrafts((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  }

  return (
    <Modal title={`Treino de ${dayNames[day].toLocaleLowerCase()}`} close={close}>
      <Form
        onDone={close}
        onSave={async () => {
          const cleaned = drafts.map((exercise) => ({
            ...exercise,
            name: exercise.name.trim(),
            reps: String(exercise.reps).trim(),
          }));
          if (cleaned.some((exercise) => !exercise.name || exercise.name.length > 100 || !exercise.reps || !Number.isInteger(exercise.sets) || exercise.sets < 1 || exercise.sets > 30)) {
            throw new Error('Preencha o nome, as repetições e de 1 a 30 séries para cada exercício.');
          }
          const next: AppState = {
            ...state,
            days: [...state.days.filter((entry) => entry.day !== day), { day, exercises: cleaned }],
          };
          return save(next);
        }}
      >
        <div className="stack">
          {drafts.map((exercise, index) => (
            <fieldset className="surface stack" key={exercise.id}>
              <label>
                Exercício
                <input
                  name={`name-${index}`}
                  value={exercise.name}
                  maxLength={100}
                  required
                  onChange={(event) => update(index, { name: event.target.value })}
                />
              </label>
              <div className="fields">
                <label>
                  Séries
                  <input
                    name={`sets-${index}`}
                    type="number"
                    min={1}
                    max={30}
                    step={1}
                    value={exercise.sets}
                    required
                    onChange={(event) => update(index, { sets: Number(event.target.value) })}
                  />
                </label>
                <label>
                  Repetições planejadas
                  <input
                    name={`reps-${index}`}
                    value={exercise.reps}
                    maxLength={40}
                    placeholder="8–12"
                    required
                    onChange={(event) => update(index, { reps: event.target.value })}
                  />
                </label>
              </div>
              <button
                className="button button-ghost"
                type="button"
                onClick={() => setDrafts((items) => items.filter((_, itemIndex) => itemIndex !== index))}
              >
                <Icon name="close" size={16} /> Remover exercício
              </button>
            </fieldset>
          ))}
        </div>
        <button
          className="button button-secondary"
          type="button"
          onClick={() => setDrafts((items) => [...items, { id: uid(), name: '', sets: 3, reps: '8–12' }])}
        >
          <Icon name="plus" size={17} /> Adicionar exercício
        </button>
        {drafts.length === 0 && <p className="muted">Sem exercícios neste dia. Ao salvar, ele ficará como descanso.</p>}
      </Form>
    </Modal>
  );
}

function SetLogger({
  exercise,
  state,
  today,
  save,
  close,
}: {
  exercise: Exercise;
  state: AppState;
  today: string;
  save: SectionProps['save'];
  close: () => void;
}) {
  const previous = state.sets.find((entry) => entry.date === today && entry.id === exercise.id);
  const initial = previous?.series ?? Array.from({ length: exercise.sets }, () => ({ reps: '', load: null as number | null }));
  const [series, setSeries] = useDraft<Array<{ reps: number | string; load: number | string | null }>>(`workout:series:${exercise.id}:${today}`, initial);

  function update(index: number, patch: Partial<{ reps: number | string; load: number | string | null }>) {
    setSeries((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  }

  return (
    <Modal title={exercise.name} close={close}>
      <Form
        onDone={close}
        onSave={async () => {
          const logged: Series[] = series.map(({ reps, load }) => ({
            reps: Number(reps),
            load: load === null || load === '' ? null : number(String(load)),
          }));
          if (!logged.length || logged.some(({ reps, load }) => !Number.isInteger(reps) || reps < 1 || (load !== null && (!Number.isFinite(load) || load < 0)))) {
            throw new Error('Informe repetições inteiras e uma carga válida para cada série.');
          }
          const next: AppState = {
            ...state,
            sets: [
              ...state.sets.filter((entry) => entry.date !== today || entry.id !== exercise.id),
              { date: today, id: exercise.id, name: exercise.name, series: logged },
            ],
          };
          return save(next);
        }}
      >
        <p className="muted">{dateLabel(today)} · Deixe a carga em branco se não usou peso.</p>
        <div className="stack">
          {series.map((item, index) => (
            <fieldset className="series-row" key={index}>
              <label>
                Série {index + 1} · rep.
                <input
                  name={`reps-${index}`}
                  inputMode="numeric"
                  type="number"
                  min={1}
                  step={1}
                  value={item.reps}
                  required
                  onChange={(event) => update(index, { reps: event.target.value })}
                />
              </label>
              <label>
                Carga (kg)
                <input
                  name={`load-${index}`}
                  inputMode="decimal"
                  value={item.load ?? ''}
                  placeholder="Ex.: 25"
                  onChange={(event) => update(index, { load: event.target.value })}
                />
              </label>
              <button className="button button-ghost" type="button" aria-label={`Remover série ${index + 1}`} onClick={() => setSeries((items) => items.filter((_, itemIndex) => itemIndex !== index))}>
                <Icon name="close" size={16} />
              </button>
            </fieldset>
          ))}
        </div>
        <button className="button button-secondary" type="button" onClick={() => setSeries((items) => [...items, { reps: '', load: null }])}>
          <Icon name="plus" size={17} /> Adicionar série
        </button>
      </Form>
    </Modal>
  );
}

function ImportPreview({
  imported,
  state,
  save,
  close,
}: {
  imported: WorkoutDay[];
  state: AppState;
  save: SectionProps['save'];
  close: () => void;
}) {
  const importedDays = new Set(imported.map((entry) => entry.day));

  return (
    <Modal title="Revisar treino importado" close={close}>
      <Form
        action="Aplicar ficha"
        onDone={close}
        onSave={async () => save({
          ...state,
          days: [...state.days.filter((entry) => !importedDays.has(entry.day)), ...imported],
        })}
      >
        <p>Os treinos destes dias serão substituídos. O histórico de séries fica salvo.</p>
        <ul className="record-list">
          {imported.map((entry) => (
            <li className="surface record-row" key={entry.day}>
              <strong>{dayNames[entry.day]}</strong>
              <span>{entry.exercises.map((exercise) => exercise.name).join(', ') || 'Descanso'}</span>
            </li>
          ))}
        </ul>
      </Form>
    </Modal>
  );
}

export default function Workout({ state, today, save }: SectionProps) {
  const todayWeekday = weekday(today);
  const [selectedDay, setSelectedDay] = useDraft<number | null>('view:workout:selected-day', null);
  const [editorOpen, setEditorOpen] = useDraft<boolean>('view:workout:editor-open', false);
  const [logging, setLogging] = useDraft<Exercise | null>('view:workout:logging', null);
  const [importing, setImporting] = useDraft<boolean>('view:workout:importing', false);
  const [imported, setImported] = useDraft<WorkoutDay[] | null>('view:workout:imported', null);
  const activeDay = selectedDay ?? todayWeekday;
  const exercises = state.days.find((entry) => entry.day === activeDay)?.exercises ?? [];

  const completed = exercises.filter(exercise => recordFor(state, exercise, today).current).length;
  const progress = exercises.length ? Math.round(completed / exercises.length * 100) : 0;

  function startImportFiles(files: { name: string; text: string }[]) {
    const { days } = parseWorkoutFiles(files);
    setImported(days.map(({ day, exercises }) => ({
      day,
      exercises: exercises.map((exercise) => ({ ...exercise, id: uid() })),
    })));
    setImporting(false);
  }

  return (
    <div className="workout-page">
      <header className="page-heading row between">
        <div><h1>Treino</h1><p className="muted">Seu plano semanal.</p></div>
        <button className="button button-ghost" type="button" onClick={() => setImporting(true)}>
          <Icon name="upload" size={17} />Importar JSON
        </button>
      </header>

      <nav className="week-grid" aria-label="Escolher dia da semana">
        {dayNames.map((name, index) => {
          const scheduled = state.days.some((entry) => entry.day === index && entry.exercises.length > 0);
          const active = activeDay === index;
          return (
            <button
              key={name}
              type="button"
              className={`week-day ${active ? 'is-selected' : ''} ${index === todayWeekday ? 'is-today' : ''} ${scheduled ? 'has-workout' : ''}`.trim()}
              aria-pressed={active}
              aria-label={`${name}${index === todayWeekday ? ', hoje' : ''}${scheduled ? ', treino programado' : ', descanso'}`}
              onClick={() => setSelectedDay(index)}
            >
              <span className="week-day-name">{name.slice(0, 3)}</span>
              <strong>{new Date(Date.parse(`${today}T12:00:00Z`) + (index - todayWeekday) * 86400000).getUTCDate()}</strong>
              <span className="week-dot" aria-hidden="true" />
            </button>
          );
        })}
      </nav>

      <section className="surface stack workout-session">
        <div className="session-heading row between">
          <div>
            <h2>{dayNames[activeDay]} {activeDay === todayWeekday && <span className="pill">Hoje</span>}</h2>
            <p className="muted">{exercises.length ? `${completed} de ${exercises.length} ${exercises.length === 1 ? "exercício" : "exercícios"}` : 'Dia de descanso'}</p>
          </div>
          {exercises.length > 0 && <div className="workout-ring" role="progressbar"
            aria-label="Exercícios concluídos" aria-valuenow={progress} aria-valuetext={`${completed} de ${exercises.length}`}>
            <svg viewBox="0 0 64 64" aria-hidden="true">
              <circle cx="32" cy="32" r="28" stroke="var(--line)" />
              <circle cx="32" cy="32" r="28" pathLength="100" strokeDasharray={`${progress} 100`} />
            </svg>
            <strong>{progress}%</strong>
          </div>}
        </div>

        {exercises.length ? (
          <ul className="record-list">
            {exercises.map((exercise) => {
              const { current, previous } = recordFor(state, exercise, today);
              return (
                <li className="record-row workout-exercise stack" key={exercise.id}>
                  <div className="exercise-heading row between">
                    <div>
                      <h3>{exercise.name}</h3>
                      <p className="muted">{exercise.sets} {exercise.sets === 1 ? 'série' : 'séries'} · {exercise.reps} rep.</p>
                    </div>
                    <button
                      type="button"
                      className={`button ${current ? 'button-secondary' : 'button-primary'}`}
                      onClick={() => setLogging(exercise)}
                    >
                      <Icon name={current ? 'edit' : 'check'} size={16} />
                      {current ? 'Editar séries' : 'Feito'}
                    </button>
                  </div>
                  {current && <p><span className="pill">Concluído</span> {seriesSummary(current.series)}</p>}
                  {previous && <small className="muted">Última sessão · {dateLabel(previous.date)} · {seriesSummary(previous.series)}</small>}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="workout-rest">
            <span className="icon-tile"><Icon name="dumbbell" size={24} /></span>
            <button className="button button-primary" type="button" onClick={() => setEditorOpen(true)}>
              <Icon name="plus" size={17} />Adicionar exercícios
            </button>
          </div>
        )}
      </section>

      {exercises.length > 0 && <div className="row section">
        <button className="button button-secondary" type="button" onClick={() => setEditorOpen(true)}>
          <Icon name="edit" size={17} /> Editar {dayNames[activeDay].toLocaleLowerCase()}
        </button>
      </div>}

      {editorOpen && <ExerciseEditor day={activeDay} exercises={exercises} state={state} save={save} close={() => setEditorOpen(false)} />}
      {logging && <SetLogger exercise={logging} state={state} today={today} save={save} close={() => setLogging(null)} />}
      {importing && (
        <ImportDialog
          close={() => setImporting(false)}
          multiple
          onReview={startImportFiles}
        />
      )}
      {imported !== null && (
        <ImportPreview
          imported={imported}
          state={state}
          save={save}
          close={() => setImported(null)}
        />
      )}
    </div>
  );
}
