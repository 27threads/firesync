import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { agoLabel, brasiliaLabel } from './heroMapModel';
import { NAME_MAX, PIN_LABEL, STATUS_LABEL, UPDATE_MAX, parseCoord, type PinKind, type PinStatus, type PinUpdate } from './pins';
import { FIELDS, GROUP_FIELDS, GROUP_LABEL, PEOPLE_MAX, fieldsSummary, groupsFor, shownFields, toggleField, type ReportFields } from './reportFields';

/** Coordenada com vírgula decimal e 5 casas (~1 m), como se lê no rádio. */
const formatCoord = (value: number) => value.toFixed(5).replace('.', ',');

// Um campo de latitude ou longitude: digitar move o pino; arrastar o pino atualiza o campo (fora da digitação).
function CoordField({ label, value, max, disabled, onChange }: { label: string; value: number; max: number; disabled?: boolean; onChange: (value: number) => void }) {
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
        disabled={disabled}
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

/** Há quanto tempo, com "agora" no primeiro minuto (em vez de "há 0 min"). */
const since = (iso: string, now: number) => (now - Date.parse(iso) < 60_000 ? 'agora' : agoLabel(iso, now));

type NewUpdate = { status: PinStatus | null; text: string; fields?: ReportFields };

const FIELD_BY_KEY = new Map(FIELDS.map((field) => [field.key, field]));

// Os campos de um toque do informe (RFC 0005), em grupos: ao chegar, agora e no fim, o mais provável primeiro.
function FieldRows({ status, fields, onChange }: { status: PinStatus | null; fields: ReportFields; onChange: (fields: ReportFields) => void }) {
  return (
    <div className="hm-pin-card__fields-form">
      {groupsFor(status).map((group) => (
        <div key={group} className="hm-pin-card__group">
          <h5>{GROUP_LABEL[group]}</h5>
          {GROUP_FIELDS[group].map((key) =>
            key === 'people' ? (
              <label key={key} className="hm-pin-card__people">
                Pessoas no combate
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={PEOPLE_MAX}
                  value={fields.people ?? ''}
                  onChange={(event) => {
                    const value = Number.parseInt(event.target.value, 10);
                    const next = { ...fields };
                    if (Number.isInteger(value) && value >= 0 && value <= PEOPLE_MAX) next.people = value;
                    else delete next.people;
                    onChange(next);
                  }}
                />
              </label>
            ) : (
              <div key={key} className="hm-pin-card__field" role="group" aria-label={FIELD_BY_KEY.get(key)!.label}>
                <span>{FIELD_BY_KEY.get(key)!.label}</span>
                {FIELD_BY_KEY.get(key)!.options.map(([value, label]) => {
                  const current = fields[key];
                  const on = Array.isArray(current) ? current.includes(value) : current === value;
                  return (
                    <button key={value} type="button" aria-pressed={on} onClick={() => onChange(toggleField(fields, FIELD_BY_KEY.get(key)!, value))}>
                      {label}
                    </button>
                  );
                })}
              </div>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

// Nova atualização do ponto: o status (opcional, um toque), os campos do informe (abertos com o status que pede) e a
// ação ou comentário da equipe. A hora entra sozinha.
function UpdateForm({ onAdd }: { onAdd: (update: NewUpdate) => void }) {
  const [status, setStatus] = useState<PinStatus | null>(null);
  const [text, setText] = useState('');
  const [fields, setFields] = useState<ReportFields>({});
  const [more, setMore] = useState(false);
  const groups = groupsFor(status);
  const picked = more ? shownFields(fields, groups) : undefined;
  return (
    <form
      className="hm-pin-card__form"
      onSubmit={(event) => {
        event.preventDefault();
        onAdd(picked ? { status, text: text.trim(), fields: picked } : { status, text: text.trim() });
        setStatus(null);
        setText('');
        setFields({});
        setMore(false);
      }}
    >
      <div className="hm-pin-card__status" role="group" aria-label="Status">
        {(Object.keys(STATUS_LABEL) as PinStatus[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={status === key}
            onClick={() => {
              const next = status === key ? null : key;
              setStatus(next);
              setMore(groupsFor(next).length > 0);
            }}
          >
            {STATUS_LABEL[key]}
          </button>
        ))}
      </div>
      {groups.length > 0 && (
        <button type="button" className="hm-pin-card__more" aria-expanded={more} onClick={() => setMore(!more)}>
          <Icon name="chevron-down" size={16} /> {more ? 'Menos detalhes' : 'Mais detalhes do fogo'}
        </button>
      )}
      {more && <FieldRows status={status} fields={fields} onChange={setFields} />}
      <label>
        Ação ou comentário
        <textarea rows={2} maxLength={UPDATE_MAX} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <button type="submit" className="hm-pin-card__add" disabled={!status && !text.trim() && !picked}>
        Registrar atualização
      </button>
    </form>
  );
}

// O nome ou número: só vai para o ponto no ✓ (ou Enter), para ficar claro quando salvou. Fechar o cartão também salva.
function NameField({ name, onSave, onDraft }: { name: string; onSave: (name: string) => void; onDraft: (draft: string) => void }) {
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  const changed = draft.trim() !== name.trim();
  return (
    <form
      className="hm-pin-card__name"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) onSave(draft.trim());
      }}
    >
      <label htmlFor="hm-pin-name">Nome ou número</label>
      <div>
        <input
          id="hm-pin-name"
          value={draft}
          maxLength={NAME_MAX}
          placeholder="Ex.: Equipe 3, Brigada Alfa"
          enterKeyHint="done"
          onChange={(event) => {
            setDraft(event.target.value);
            onDraft(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (changed) onSave(draft.trim());
            }
          }}
          data-unsaved={changed || undefined}
        />
        {changed && (
          <button type="submit" className="hm-pin-card__save" aria-label="Salvar nome" title="Salvar nome">
            <Icon name="check" size={16} />
          </button>
        )}
      </div>
    </form>
  );
}

/** "✓ Salvo neste aparelho" por alguns segundos, depois de salvar o nome ou o tipo do ponto. */
function useSavedFlash(kind: PinKind | null) {
  const [saved, setSaved] = useState(false);
  const previous = useRef(kind);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const flash = () => {
    setSaved(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), 6000);
  };
  useEffect(() => {
    if (kind && kind !== previous.current) flash();
    previous.current = kind;
  }, [kind]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [saved, flash] as const;
}

interface Props {
  at: { lat: number; lon: number };
  /** null: o pino acabou de cair e ainda não tem tipo. */
  kind: PinKind | null;
  name?: string;
  updates?: PinUpdate[];
  /** Agora (ms), para o "há X min" das atualizações. */
  now?: number;
  onMove: (lat: number, lon: number) => void;
  onChoose: (kind: PinKind) => void;
  onSwitch: () => void;
  onRemove: () => void;
  onClose: () => void;
  onRename: (name: string) => void;
  onAddUpdate: (update: NewUpdate) => void;
  /** Numa operação: o nome dela (o ponto vai para todos) e a equipe que lançou o ponto. */
  operation?: string | null;
  author?: string;
  /** false: ponto de outra equipe da operação, que só ela e o comando mudam. Atualizar, todos podem. */
  canEdit?: boolean;
  /** Os tipos que este celular pode marcar (numa operação, a equipe só marca equipe de combate). */
  kinds?: PinKind[];
}

// O cartão do pino: a coordenada para ajustar à mão, o tipo do lugar (equipe de combate ou centro de comando) e, depois
// de marcado, o nome ou número e as atualizações da equipe, da mais nova para a mais antiga.
export function PinCard(props: Props) {
  const { at, kind, name, updates, now = Date.now(), onMove, onChoose, onSwitch, onRemove, onClose, onRename, onAddUpdate } = props;
  const { operation = null, author, canEdit = true, kinds = ['team', 'command'] } = props;
  const title = kind ? name?.trim() || PIN_LABEL[kind] : 'Marcar este ponto';
  const [saved, flash] = useSavedFlash(kind);
  const draft = useRef<string | null>(null); // o nome digitado e ainda não salvo, para salvar ao fechar
  const rename = (next: string) => {
    draft.current = null;
    onRename(next);
    flash();
  };
  return (
    <section className="hm-me-panel hm-pin-card" aria-label={title}>
      <button
        type="button"
        className="hm-me-panel__close"
        onClick={() => {
          if (draft.current !== null) onRename(draft.current);
          onClose();
        }}
        aria-label="Fechar"
      >
        <Icon name="x" size={16} />
      </button>
      <h3>{title}</h3>
      {kind && name?.trim() && <p className="hm-pin-card__kind">{PIN_LABEL[kind]}</p>}
      {kind && author && <p className="hm-pin-card__kind">Lançado por {author}</p>}
      {saved && (
        <p className="hm-pin-card__saved" role="status">
          <Icon name="check" size={16} /> Salvo neste aparelho
        </p>
      )}
      {kind && canEdit && (
        <NameField
          name={name ?? ''}
          onSave={rename}
          onDraft={(value) => {
            draft.current = value.trim() === (name ?? '').trim() ? null : value.trim();
          }}
        />
      )}
      <div className="hm-pin-card__coords">
        <CoordField label="Latitude" value={at.lat} max={90} disabled={!canEdit} onChange={(lat) => onMove(lat, at.lon)} />
        <CoordField label="Longitude" value={at.lon} max={180} disabled={!canEdit} onChange={(lon) => onMove(at.lat, lon)} />
      </div>
      {kind ? (
        <>
          <h4>Atualizações</h4>
          <UpdateForm onAdd={onAddUpdate} />
          {updates && updates.length > 0 && (
            <ol className="hm-pin-card__log">
              {[...updates].reverse().map((u) => (
                <li key={u.at + u.text}>
                  <time dateTime={u.at}>{`${brasiliaLabel(u.at)} · ${since(u.at, now)}${u.team ? ` · ${u.team}` : ''}`}</time>
                  {u.status && <b>{STATUS_LABEL[u.status]}</b>}
                  {u.fields && <span className="hm-pin-card__fields">{fieldsSummary(u.fields)}</span>}
                  {u.text && <span>{u.text}</span>}
                </li>
              ))}
            </ol>
          )}
          {operation ? (
            <p className="hm-pin-card__local">Dividido com a operação {operation}.</p>
          ) : (
            <>
              <p className="hm-pin-card__local">As atualizações ficam só neste aparelho.</p>
              {kind !== 'planned_front' && (
                <button type="button" onClick={onSwitch}>
                  <Icon name={kind === 'team' ? 'flag' : 'hard-hat'} size={16} />
                  {kind === 'team' ? 'Trocar para centro de comando' : 'Trocar para equipe de combate'}
                </button>
              )}
              <button type="button" onClick={onRemove}>
                <Icon name="x" size={16} /> Remover ponto
              </button>
            </>
          )}
        </>
      ) : (
        <>
          {operation ? (
            <p>Arraste o pino para ajustar. O que é este lugar? O ponto vai para a operação {operation}.</p>
          ) : (
            <p>Arraste o pino para ajustar. O que é este lugar? O ponto fica só neste aparelho.</p>
          )}
          {kinds.includes('team') && (
            <button type="button" onClick={() => onChoose('team')}>
              <Icon name="hard-hat" size={16} /> Equipe de combate
            </button>
          )}
          {kinds.includes('command') && (
            <button type="button" onClick={() => onChoose('command')}>
              <Icon name="flag" size={16} /> Centro de comando
            </button>
          )}
          {kinds.includes('planned_front') && (
            <button type="button" onClick={() => onChoose('planned_front')}>
              <Icon name="flame" size={16} /> Frente prevista
            </button>
          )}
        </>
      )}
    </section>
  );
}
