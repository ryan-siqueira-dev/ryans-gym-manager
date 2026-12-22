import { useEffect, useRef, useState } from 'react';

interface FoodLabelPhotoProps {
  onPhoto: (image: string) => void;
  disabled?: boolean;
}

const MAX_BASE64_LENGTH = 900_000;
const MAX_IMAGE_SIDE = 1800;

function loadImage(file: File): Promise<{ image: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => resolve({ image, url });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível abrir essa imagem.'));
    };
    image.src = url;
  });
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Não foi possível preparar a foto.'));
    }, 'image/jpeg', quality);
  });
}

function blobBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === 'string') resolve(result.slice(result.indexOf(',') + 1));
      else reject(new Error('Não foi possível preparar a foto.'));
    };
    reader.onerror = () => reject(new Error('Não foi possível preparar a foto.'));
    reader.readAsDataURL(blob);
  });
}

async function compressImage(file: File): Promise<string> {
  const { image, url } = await loadImage(file);
  try {
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    let width = Math.max(1, Math.round(image.naturalWidth * scale));
    let height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Não foi possível preparar a foto.');

    for (let attempt = 0; attempt < 8; attempt++) {
      canvas.width = width;
      canvas.height = height;
      context.drawImage(image, 0, 0, width, height);
      const quality = Math.max(.42, .84 - attempt * .06);
      const encoded = await blobBase64(await canvasBlob(canvas, quality));
      if (encoded.length <= MAX_BASE64_LENGTH) return encoded;
      width = Math.max(1, Math.round(width * .8));
      height = Math.max(1, Math.round(height * .8));
    }
    throw new Error('A foto ficou grande demais. Tente uma imagem menor ou mais próxima do rótulo.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function FoodLabelPhoto({ onPhoto, disabled = false }: FoodLabelPhotoProps) {
  const request = useRef(0);
  const mounted = useRef(true);
  const callback = useRef(onPhoto);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { callback.current = onPhoto; }, [onPhoto]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current++;
    };
  }, []);

  async function handlePhoto(file?: File) {
    const id = ++request.current;
    setError('');
    if (!file) return;
    // Camera and gallery providers on mobile Safari sometimes return an empty
    // MIME type for valid photos. Let the browser's image decoder decide.
    if (file.type && !file.type.startsWith('image/')) {
      setError('Selecione uma foto em formato de imagem.');
      return;
    }

    setProcessing(true);
    try {
      const image = await compressImage(file);
      if (!mounted.current || request.current !== id) return;
      callback.current(image);
    } catch (reason) {
      if (mounted.current && request.current === id) {
        setError(reason instanceof Error ? reason.message : 'Não foi possível preparar essa foto.');
      }
    } finally {
      if (mounted.current && request.current === id) setProcessing(false);
    }
  }

  const busy = disabled || processing;
  return (
    <section className="stack" aria-label="Foto da embalagem">
      <p className="muted">Fotografe o nome do produto e a tabela nutricional com boa luz e sem reflexos. A imagem será reduzida e enviada ao Gemini.</p>
      <label className="field">
        <span>Tirar foto da embalagem</span>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            void handlePhoto(file);
          }}
        />
      </label>
      <label className="field">
        <span>Escolher foto da galeria</span>
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            void handlePhoto(file);
          }}
        />
      </label>
      {processing && <p className="muted" role="status">Preparando a foto…</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
