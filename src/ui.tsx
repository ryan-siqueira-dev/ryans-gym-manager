import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

const shapes: Record<string, ReactNode> = {
  dumbbell: <><path d="M6 7v10M18 7v10M3 9v6m18-6v6M6 12h12"/></>,
  fork: <><path d="M4 3v5a3 3 0 0 0 6 0V3M7 3v18m11 0V3c-3 2-4 6-4 10h4"/></>,
  scale: <><rect x="3" y="4" width="18" height="17" rx="4"/><path d="M8 10a5 5 0 0 1 8 0m-4 1 2-3"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  upload: <path d="M12 16V4m-4 4 4-4 4 4M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4"/>,
  edit: <path d="m14 6 4 4m-2-6 2-2 4 4-2 2M5 15 16 4l4 4L9 19l-5 1z"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  chevron: <path d="m9 5 7 7-7 7"/>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4m8-4v4M3 10h18"/></>,
  trend: <path d="m3 17 6-6 4 4 8-9m-6 0h6v6"/>,
  logout: <path d="M11 4H5v16h6m-2-8h12m-4-4 4 4-4 4"/>,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  refresh: <path d="M20 10a8 8 0 1 0-1.6 6.9M20 4v6h-6"/>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></>,
  moon: <path d="M20.8 13.1A8.5 8.5 0 0 1 10.9 3.2 8.5 8.5 0 1 0 20.8 13.1Z"/>,
  spinner: <path d="M20 12a8 8 0 1 1-8-8"/>,
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[name]}</svg>;
}

export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const node = ref.current;
    if (node && !node.open) node.showModal();
    return () => { if (node?.open) node.close(); };
  }, []);
  return <dialog ref={ref} aria-labelledby={titleId} onCancel={(event) => {event.preventDefault(); close();}}>
    <div className="modal-heading row between"><h2 id={titleId}>{title}</h2><button type="button" className="button button-ghost icon-button" aria-label="Fechar" onClick={close}><Icon name="close" /></button></div>
    {children}
  </dialog>;
}

interface FormProps {
  children: ReactNode;
  onSave: (data: FormData) => Promise<boolean | void>;
  onDone: () => void;
  action?: string;
}

export function Form({ children, onSave, onDone, action = 'Salvar' }: FormProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    try {
      if (await onSave(data) !== false) onDone();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Tente novamente.');
    } finally {
      setPending(false);
    }
  }
  return <form className="stack form" onSubmit={submit}>{children}{error && <p className="error" role="alert">{error}</p>}<button className="button button-primary" type="submit" disabled={pending}>{pending ? 'Aguarde…' : action}</button></form>;
}

type ImportDialogProps = { close: () => void } & (
  | { multiple?: false; onReview: (source: string) => void }
  | { multiple: true; onReview: (files: { name: string; text: string }[]) => void }
);

export function ImportDialog({ close, onReview, multiple }: ImportDialogProps) {
  return <Modal title="Importar JSON" close={close}>
    <Form onDone={close} action="Revisar importação" onSave={async (data) => {
      const files = data.getAll('json').filter((file): file is File => file instanceof File);
      if (!files.length || files.some((file) => !file.name.toLowerCase().endsWith('.json'))) {
        throw new Error('Selecione pelo menos um arquivo .json.');
      }
      if (multiple) {
        onReview(await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() }))));
      } else {
        onReview(await files[0].text());
      }
      return false;
    }}>
      <label>{multiple ? 'Arquivos JSON' : 'Arquivo JSON'}<input name="json" type="file" accept=".json,application/json" required multiple={multiple} /></label>
      {multiple && <p className="muted">Selecione um ou mais arquivos para montar a semana. Cada dia só pode aparecer uma vez.</p>}
    </Form>
  </Modal>;
}
