import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { scanRegion, validBarcode } from './barcode';

interface BarcodeReaderProps {
  onRead: (barcode: string) => void;
  onClose: () => void;
}

type Detector = { detect: (canvas: HTMLCanvasElement) => Promise<{ rawValue: string }[]> };
type CameraOptions = MediaTrackConstraintSet & { torch?: boolean; focusMode?: string };

function createDecoder(photo = false) {
  const reader = new BrowserMultiFormatReader(new Map<DecodeHintType, unknown>([
    [DecodeHintType.TRY_HARDER, photo],
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_8, BarcodeFormat.EAN_13, BarcodeFormat.UPC_A]],
  ]));
  const Native = (window as Window & { BarcodeDetector?: new(options: { formats: string[] }) => Detector }).BarcodeDetector;
  let detector: Detector | undefined;
  try {
    if (Native) detector = new Native({ formats: ['ean_8', 'ean_13', 'upc_a'] });
  } catch { /* Unsupported formats on this device. */ }

  return async (canvas: HTMLCanvasElement) => {
    if (detector) {
      try {
        const code = (await detector.detect(canvas)).find(item => validBarcode(item.rawValue));
        if (code) return code.rawValue;
      } catch { detector = undefined; }
    }
    try {
      const code = reader.decodeFromCanvas(canvas).getText();
      if (validBarcode(code)) return code;
    } catch { /* No readable barcode in this frame. */ }
  };
}

async function decodePhoto(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
    const w = Math.max(1, Math.round(image.naturalWidth * scale));
    const h = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    const decode = createDecoder(true);
    for (const rotate of [false, true]) {
      canvas.width = rotate ? h : w;
      canvas.height = rotate ? w : h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      if (rotate) ctx.setTransform(0, 1, -1, 0, h, 0);
      ctx.drawImage(image, 0, 0, w, h);
      const code = await decode(canvas);
      if (code) return code;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function BarcodeReader({ onRead, onClose }: BarcodeReaderProps) {
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const generation = useRef(0);
  const zoom = useRef(1);
  const [magnification, setMagnification] = useState(1);
  const onReadRef = useRef(onRead);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState<boolean>();
  const [manualCode, setManualCode] = useState('');
  const [error, setError] = useState('');
  const [manualError, setManualError] = useState('');
  const [readingPhoto, setReadingPhoto] = useState(false);

  useEffect(() => { onReadRef.current = onRead; }, [onRead]);

  function stop() {
    generation.current++;
    track.current?.stop();
    track.current = null;
    if (video.current) video.current.srcObject = null;
  }

  function finish(code: string) {
    stop();
    onReadRef.current(code);
    navigator.vibrate?.(60);
  }

  useEffect(() => {
    const id = ++generation.current;
    const preview = video.current!;
    preview.scrollIntoView({ block: 'center' });
    let timer: number;
    setReady(false);
    setError('');
    setTorch(undefined);
    zoom.current = 1;
    setMagnification(1);
    function fail(message: string) {
      if (generation.current !== id) return;
      stop();
      setError(message);
    }
    async function startCamera() {
      if (!window.isSecureContext) return fail('A câmera ao vivo exige HTTPS. Use uma foto ou digite o código.');
      if (!navigator.mediaDevices?.getUserMedia) return fail('Câmera indisponível neste navegador. Use uma foto ou digite o código.');
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (generation.current !== id) {
          media.getTracks().forEach(t => t.stop());
          return;
        }
        const camera = media.getVideoTracks()[0];
        track.current = camera;
        camera.onended = () => fail('A câmera foi interrompida. Tente abrir novamente.');
        preview.srcObject = media;
        await preview.play();
        if (generation.current !== id) return;
        const caps = camera.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] }) | undefined;
        if (caps?.torch) setTorch(false);
        if (caps?.focusMode?.includes('continuous')) {
          const focus: CameraOptions = { focusMode: 'continuous' };
          void camera.applyConstraints({ advanced: [focus] }).catch(() => {});
        }
        setReady(true);
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        const decode = createDecoder();
        async function scan() {
          if (generation.current !== id) return;
          if (!document.hidden && preview.readyState >= 2 && preview.clientHeight) {
            const { x, y, w, h } = scanRegion(preview.videoWidth, preview.videoHeight, preview.clientWidth / preview.clientHeight, zoom.current);
            const width = Math.round(Math.min(w, 1280));
            const height = Math.round(width * h / w);
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width;
              canvas.height = height;
            }
            ctx.drawImage(preview, x, y, w, h, 0, 0, width, height);
            const code = await decode(canvas);
            if (generation.current !== id) return;
            if (code) return finish(code);
          }
          timer = window.setTimeout(() => void scan().catch(scanFailed), 110);
        }
        function scanFailed() { fail('Não foi possível ler a câmera. Tente novamente ou use uma foto.'); }
        void scan().catch(scanFailed);
      } catch (reason) {
        fail(reason instanceof Error && reason.name === 'NotAllowedError'
          ? 'Permita o acesso à câmera nas configurações do navegador e tente novamente.'
          : 'Não foi possível abrir a câmera. Feche outros aplicativos que estejam usando a câmera.');
      }
    }
    void startCamera();
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [attempt]);

  async function readPhoto(file: File) {
    stop();
    const id = generation.current;
    setReadingPhoto(true);
    setError('');
    try {
      const code = await decodePhoto(file);
      if (generation.current !== id) return;
      if (code) return finish(code);
      setError('Não encontrei o código. Inclua todas as barras e uma margem clara nas duas pontas.');
    } catch {
      if (generation.current === id) setError('Não consegui abrir a foto. Tente outra imagem.');
    } finally {
      if (generation.current === id) setReadingPhoto(false);
    }
  }

  function submit() {
    if (!validBarcode(manualCode)) {
      setManualError('Confira os 8, 12 ou 13 dígitos, incluindo o último número.');
      return;
    }
    finish(manualCode);
  }

  return (
    <section className="stack scanner" aria-label="Leitor de código de barras">
      <div className="row between">
        <strong>Código de barras</strong>
        <button type="button" className="button button-ghost" onClick={onClose}>Fechar leitor</button>
      </div>
      <div className="scanner-preview" hidden={!!error || readingPhoto}>
        <video ref={video} style={{ transform: `scale(${magnification})` }} autoPlay muted playsInline aria-label="Prévia da câmera" />
        <div className="scanner-guide" aria-hidden="true" />
        <span role="status">{ready ? 'Centralize as barras na moldura' : 'Abrindo câmera…'}</span>
        {ready && <div className="scanner-controls">
          <button type="button" aria-label="Ampliar duas vezes" aria-pressed={magnification === 2} onClick={() => {
            zoom.current = zoom.current === 1 ? 2 : 1;
            setMagnification(zoom.current);
          }}>2×</button>
          {torch !== undefined && <button type="button" aria-pressed={torch} onClick={async () => {
            const camera = track.current;
            if (!camera) return;
            const light: CameraOptions = { torch: !torch };
            try {
              await camera.applyConstraints({ advanced: [light] });
              if (camera === track.current) setTorch(!torch);
            } catch { if (camera === track.current) setTorch(undefined); }
          }}>Lanterna</button>}
        </div>}
      </div>
      {error && <><p role="status">{error}</p>
        <button type="button" className="button button-secondary" onClick={() => setAttempt(attempt + 1)}>Reabrir câmera</button></>}
      {readingPhoto && <p role="status">Lendo foto…</p>}
      <label className="field">Ler pela foto
        <input type="file" accept="image/*" disabled={readingPhoto} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void readPhoto(file);
        }} />
      </label>
      <div className="scanner-manual">
        <label className="field">Digitar código
          <input inputMode="numeric" autoComplete="off" value={manualCode} enterKeyHint="search"
            onChange={event => { setManualCode(event.currentTarget.value.replace(/\D/g, '')); setManualError(''); }}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submit(); } }}
            aria-describedby={manualError ? 'barcode-manual-error' : undefined} />
        </label>
        <button className="button button-secondary" type="button" onClick={submit}>Buscar</button>
      </div>
      {manualError && <p id="barcode-manual-error" className="error" role="alert">{manualError}</p>}
    </section>
  );
}
