// Passar informes de um celular a outro sem sinal nenhum (RFC 0005, camada 4): quem não tem sinal mostra um QR com
// os informes que esperam; outro celular da operação lê com a câmera e manda quando tiver sinal. A linha também pode
// chegar por SMS ou rádio e ser colada aqui. Tudo vai no formato F1 (compact.ts).
import { useEffect, useRef, useState } from 'react';
import { renderSVG } from 'uqr';
import { qrPages, readCompact } from './compact';
import type { Waiting } from './useOperation';

/** O QR como imagem (SVG), sem depender de rede. */
export function QrImage({ text, label }: { text: string; label: string }) {
  const src = `data:image/svg+xml,${encodeURIComponent(renderSVG(text, { ecc: 'M', border: 2 }))}`;
  return <img className="hm-op-qr__img" src={src} alt={label} />;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Detect = (video: HTMLVideoElement) => Promise<string | null>;
interface NativeDetector {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
}
type NativeDetectorClass = (new (options: { formats: string[] }) => NativeDetector) & { getSupportedFormats?: () => Promise<string[]> };

/** O leitor do navegador (Chrome no Android) quando existe; senão o jsQR, baixado só agora. */
async function qrDetector(): Promise<Detect> {
  const Native = (window as unknown as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (Native && (await Native.getSupportedFormats?.())?.includes('qr_code')) {
    const detector = new Native({ formats: ['qr_code'] });
    return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
  }
  const { default: jsQR } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    if (!context || !video.videoWidth) return null;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    context.drawImage(video, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
  };
}

/** A câmera de trás lendo QR a cada 0,3 s até fechar; cada texto lido vai para `onText`. */
function QrReader({ onText, onError }: { onText: (text: string) => void; onError: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new TypeError('getUserMedia');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      const node = video.current;
      if (stopped || !node) return;
      node.srcObject = stream;
      await node.play();
      const detect = await qrDetector();
      const tick = async () => {
        if (stopped) return;
        const text = await detect(node).catch(() => null);
        if (text) onText(text);
        timer = window.setTimeout(() => void tick(), 300);
      };
      void tick();
    };
    start().catch(onError);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []); // a câmera abre uma vez por leitura; fechar o leitor a desliga
  return <video ref={video} className="hm-op-qr__video" muted playsInline aria-label="Câmera lendo o QR" />;
}

interface Props {
  /** Os informes que esperam sinal, em linhas F1. */
  lines: string[];
  waiting: Waiting;
  /** As linhas lidas ou coladas, para a fila deste celular. */
  onRelay: (lines: string[]) => void;
}

export function QrRelay({ lines, waiting, onRelay }: Props) {
  const [mode, setMode] = useState<'show' | 'read' | null>(null);
  const [page, setPage] = useState(0);
  const [pasted, setPasted] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState(false);
  const seen = useRef(new Set<string>());
  const pages = qrPages(lines);
  const current = Math.min(page, Math.max(0, pages.length - 1));

  const take = (text: string, source: 'read' | 'paste') => {
    const found = readCompact(text);
    const fresh = found.lines.filter((line) => !seen.current.has(line));
    fresh.forEach((line) => seen.current.add(line));
    if (fresh.length) onRelay(fresh);
    if (source === 'read') {
      if (fresh.length) setResult(`${plural(seen.current.size, 'informe recebido', 'informes recebidos')}. Eles sobem com o próximo envio deste celular.`);
      return;
    }
    const added = `${plural(found.lines.length, 'informe adicionado', 'informes adicionados')}.`;
    const other = found.other ? ` ${found.other === 1 ? '1 linha não era um informe do firesync e ficou de fora.' : `${found.other} linhas não eram um informe do firesync e ficaram de fora.`}` : '';
    setResult(added + other);
    if (found.lines.length) setPasted('');
  };

  return (
    <section className="hm-op-relay" aria-label="Sem sinal">
      <h4>Sem sinal</h4>
      {waiting.failed && waiting.count > 0 && (
        <p className="hm-op-relay__waiting" role="status">
          {`${plural(waiting.count, 'envio esperando sinal', 'envios esperando sinal')}. Eles sobem sozinhos quando a rede voltar; ou passe os informes por QR para outro celular da operação.`}
        </p>
      )}
      <div className="hm-op-relay__actions">
        <button type="button" disabled={!lines.length} onClick={() => setMode(mode === 'show' ? null : 'show')} aria-expanded={mode === 'show'}>
          Passar por QR
        </button>
        <button
          type="button"
          onClick={() => {
            setCameraError(false);
            setResult(null);
            seen.current = new Set();
            setMode(mode === 'read' ? null : 'read');
          }}
          aria-expanded={mode === 'read'}
        >
          Ler QR de outro celular
        </button>
      </div>
      {mode === 'show' && pages.length > 0 && (
        <div className="hm-op-qr">
          <QrImage text={pages[current]} label={`QR ${current + 1} de ${pages.length} dos informes`} />
          <p>Mostre para outro celular da operação. Quem tiver sinal primeiro manda; repetido não duplica.</p>
          {pages.length > 1 && (
            <div className="hm-op-qr__pager">
              <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="QR anterior">
                Anterior
              </button>
              <span>{`${current + 1} de ${pages.length}`}</span>
              <button type="button" disabled={current === pages.length - 1} onClick={() => setPage(current + 1)} aria-label="Próximo QR">
                Próximo
              </button>
            </div>
          )}
        </div>
      )}
      {mode === 'read' &&
        (cameraError ? (
          <p className="hm-me-panel__error" role="alert">
            Não deu para abrir a câmera. Cole abaixo a linha recebida, ou permita a câmera para este site.
          </p>
        ) : (
          <div className="hm-op-qr">
            <QrReader onText={(text) => take(text, 'read')} onError={() => setCameraError(true)} />
            <p>Aponte a câmera para o QR do outro celular. Com vários QR, leia um de cada vez.</p>
          </div>
        ))}
      <form
        className="hm-op-form"
        onSubmit={(event) => {
          event.preventDefault();
          take(pasted, 'paste');
        }}
      >
        <label>
          Informe recebido por mensagem
          <textarea value={pasted} rows={2} spellCheck={false} placeholder="Cole aqui a linha F1|… recebida por SMS ou rádio" onChange={(event) => setPasted(event.target.value)} />
        </label>
        <button type="submit" disabled={!pasted.trim()}>
          Adicionar
        </button>
      </form>
      {result && <p className="hm-op-relay__result">{result}</p>}
    </section>
  );
}
