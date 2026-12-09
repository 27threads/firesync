import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { PIN_LABEL, parseCoord, type PinKind } from './pins';

/** Coordenada com vírgula decimal e 5 casas (~1 m), como se lê no rádio. */
const formatCoord = (value: number) => value.toFixed(5).replace('.', ',');

// Um campo de latitude ou longitude: digitar move o pino; arrastar o pino atualiza o campo (fora da digitação).
function CoordField({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(() => formatCoord(value));
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setText(formatCoord(value));
  }, [value]);
  return (
    <label>
      {label}
      <input
        inputMode="decimal"
        value={text}
        aria-invalid={parseCoord(text, max) === null}
        onFocus={() => {
          typing.current = true;
        }}
        onBlur={() => {
          typing.current = false;
          setText(formatCoord(value));
        }}
        onChange={(event) => {
          setText(event.target.value);
          const next = parseCoord(event.target.value, max);
          if (next !== null) onChange(next);
        }}
      />
    </label>
  );
}

interface Props {
  at: { lat: number; lon: number };
  /** null: o pino acabou de cair e ainda não tem tipo. */
  kind: PinKind | null;
  onMove: (lat: number, lon: number) => void;
  onChoose: (kind: PinKind) => void;
  onSwitch: () => void;
  onRemove: () => void;
  onClose: () => void;
}

// O cartão do pino: a coordenada para ajustar à mão e o tipo do lugar (equipe de combate ou centro de comando).
export function PinCard({ at, kind, onMove, onChoose, onSwitch, onRemove, onClose }: Props) {
  const title = kind ? PIN_LABEL[kind] : 'Marcar este ponto';
  return (
    <section className="hm-me-panel hm-pin-card" aria-label={title}>
      <button type="button" className="hm-me-panel__close" onClick={onClose} aria-label="Fechar">
        <Icon name="x" size={16} />
      </button>
      <h3>{title}</h3>
      <div className="hm-pin-card__coords">
        <CoordField label="Latitude" value={at.lat} max={90} onChange={(lat) => onMove(lat, at.lon)} />
        <CoordField label="Longitude" value={at.lon} max={180} onChange={(lon) => onMove(at.lat, lon)} />
      </div>
      {kind ? (
        <>
          <button type="button" onClick={onSwitch}>
            <Icon name={kind === 'team' ? 'flag' : 'hard-hat'} size={16} />
            {kind === 'team' ? 'Trocar para centro de comando' : 'Trocar para equipe de combate'}
          </button>
          <button type="button" onClick={onRemove}>
            <Icon name="x" size={16} /> Remover ponto
          </button>
        </>
      ) : (
        <>
          <p>Arraste o pino para ajustar. O que é este lugar? O ponto fica só neste aparelho.</p>
          <button type="button" onClick={() => onChoose('team')}>
            <Icon name="hard-hat" size={16} /> Equipe de combate
          </button>
          <button type="button" onClick={() => onChoose('command')}>
            <Icon name="flag" size={16} /> Centro de comando
          </button>
        </>
      )}
    </section>
  );
}
