import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import type { IScannerControls } from '@zxing/browser';

interface BarcodeReaderProps {
  onRead: (barcode: string) => void;
  onClose: () => void;
}

const supportedBarcodes = /^(?:\d{8}|\d{12,13})$/;

function createReader() {
  return new BrowserMultiFormatReader(new Map<DecodeHintType, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_8, BarcodeFormat.EAN_13, BarcodeFormat.UPC_A]],
    [DecodeHintType.TRY_HARDER, true],
  ]));
}

export default function BarcodeReader({ onRead, onClose }: BarcodeReaderProps) {
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<IScannerControls | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const stopped = useRef(false);
  const photoRequest = useRef(0);
  const onReadRef = useRef(onRead);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [manualError, setManualError] = useState('');
  const [photoStatus, setPhotoStatus] = useState('');

  useEffect(() => { onReadRef.current = onRead; }, [onRead]);

  function stopCamera() {
    stopped.current = true;
    controls.current?.stop();
    controls.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }

  useEffect(() => {
    stopped.current = false;
    let disposed = false;
    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
        setCameraError('A câmera exige uma conexão segura (HTTPS). Digite o código abaixo.');
        return;
      }

      try {
        const media = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (disposed || stopped.current || !video.current) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = media;
        const scanner = await createReader().decodeFromStream(media, video.current, (result) => {
          if (!result || disposed || stopped.current) return;
          const barcode = result.getText();
          if (!supportedBarcodes.test(barcode)) return;
          stopCamera();
          onReadRef.current(barcode);
        });

        if (disposed || stopped.current) scanner.stop();
        else controls.current = scanner;
      } catch (error) {
        if (disposed || stopped.current) return;
        stopCamera();
        const name = error instanceof Error ? error.name : '';
        setCameraError(name === 'NotAllowedError'
          ? 'O acesso à câmera foi negado. Permita o uso da câmera ou digite o código abaixo.'
          : 'Não foi possível abrir a câmera. Digite o código abaixo.');
      }
    }

    void startCamera();
    return () => {
      disposed = true;
      photoRequest.current++;
      stopCamera();
    };
  }, []);

  function submitManualCode() {
    const barcode = manualCode.trim();
    if (!supportedBarcodes.test(barcode)) {
      setManualError('Informe um código EAN-8, UPC-A ou EAN-13 com apenas números.');
      return;
    }
    setManualError('');
    stopCamera();
    onReadRef.current(barcode);
  }

  async function readPhoto(file: File) {
    const request = ++photoRequest.current;
    stopCamera();
    setPhotoStatus('Lendo a foto…');
    const url = URL.createObjectURL(file);
    try {
      const barcode = (await createReader().decodeFromImageUrl(url)).getText();
      if (photoRequest.current !== request) return;
      if (!supportedBarcodes.test(barcode)) throw new Error('Código incompatível');
      setPhotoStatus('');
      onReadRef.current(barcode);
    } catch {
      if (photoRequest.current === request) {
        setPhotoStatus('Não encontrei um código na foto. Tente outra foto com todas as barras visíveis ou digite o número.');
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return (
    <section className="stack" aria-label="Leitor de código de barras">
      <video
        ref={video}
        autoPlay
        muted
        playsInline
        aria-label="Prévia da câmera para leitura do código de barras"
        style={{ display: cameraError || photoStatus ? 'none' : 'block', width: '100%', maxHeight: '48svh', objectFit: 'contain', borderRadius: '.7rem', background: '#111' }}
      />
      {cameraError && <p className="muted" role="status">{cameraError}</p>}
      <label className="field">
        <span>Ler pela foto</span>
        <input type="file" accept="image/*" capture="environment" onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void readPhoto(file);
        }} />
      </label>
      {photoStatus && <p className="muted" role="status">{photoStatus}</p>}
      <label className="field">
        <span>Digitar código</span>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={13}
          value={manualCode}
          onChange={(event) => {
            setManualCode(event.currentTarget.value.replace(/\D/g, ''));
            setManualError('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submitManualCode();
            }
          }}
          aria-describedby={manualError ? 'barcode-manual-error' : undefined}
        />
      </label>
      {manualError && <p id="barcode-manual-error" className="error" role="alert">{manualError}</p>}
      <div className="row">
        <button className="button button-secondary" type="button" onClick={submitManualCode}>Buscar código</button>
        <button className="button button-ghost" type="button" onClick={onClose}>Fechar leitor</button>
      </div>
    </section>
  );
}
