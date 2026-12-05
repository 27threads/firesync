import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { ApiClientError, askAssistant, fetchAuditPackage } from '../api/client';
import type { AssistantAction, AssistantMessage, AssistantResponse, AssistantSource } from '../api/types';
import { downloadBlob } from '../export/ExportBar';

export const SUGGESTED_QUESTIONS = [
  'Qual foi o pior mês no Pantanal em 2020?',
  '2024 ficou acima do normal no Cerrado?',
  'Quantos focos na Amazônia nos últimos 7 dias?',
  'Onde está queimando agora?',
  'Faça um relatório do fogo do ano passado na Amazônia.',
];

const MAX_ASSISTANT_CHARS = 4000; // same limit as the API for earlier answers sent back as history

export function describeSource(source: AssistantSource): string {
  const what = source.endpoint.includes('detections') ? `mapa do fogo, últimas ${source.hours ?? 24} h` : source.endpoint.includes('regions') ? 'lista de regiões' : 'calendário';
  const where = source.region ? ` · ${source.region}` : '';
  const when = source.start && source.end ? ` · ${source.start} a ${source.end}` : '';
  return `NASA FIRMS via firesync ${what}${where}${when} · versão dos dados ${source.data_version}`;
}

/** Bold spans in a line of the answer; the model writes light markdown and React escapes the rest. */
function inline(line: string) {
  return line.split(/\*\*(.+?)\*\*/g).map((part, index) => (index % 2 ? <strong key={index}>{part}</strong> : part));
}

/** Paragraphs and '-' / '*' bullet lists only: enough for the answers, no markdown dependency or raw HTML. */
export function AnswerText({ text }: { text: string }) {
  const blocks: { bullets: boolean; lines: string[] }[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = /^[-*•]\s+/.test(line);
    const content = line.replace(/^[-*•]\s+/, '');
    const last = blocks[blocks.length - 1];
    if (last && last.bullets === bullet && bullet) last.lines.push(content);
    else blocks.push({ bullets: bullet, lines: [content] });
  }
  return (
    <>
      {blocks.map((block, index) =>
        block.bullets ? (
          <ul key={index} className="assistant-msg__list">
            {block.lines.map((line, item) => (
              <li key={item}>{inline(line)}</li>
            ))}
          </ul>
        ) : (
          <p key={index}>{inline(block.lines[0])}</p>
        ),
      )}
    </>
  );
}

interface Turn {
  message: AssistantMessage;
  reply?: AssistantResponse;
}

interface Props {
  onShowCalendar: (action: AssistantAction) => void;
  /** Esconde só o botão flutuante (por exemplo, enquanto o hero ocupa a tela). O painel aberto não some. */
  hideBubble?: boolean;
}

function failureText(error: unknown): string {
  if (error instanceof ApiClientError && (error.code === 'assistant_unavailable' || error.code === 'rate_limited')) {
    return error.message;
  }
  return 'Assistente indisponível, use o mapa.';
}

/** A speech bubble with a small flame: the assistant talks about fire. */
function ChatIcon() {
  return (
    <svg className="assistant-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17A2.5 2.5 0 0 1 4 14.5z" />
      <path className="assistant-icon__flame" d="M12 7.5c1.6 1.4 2.6 2.7 2.6 4.1a2.6 2.6 0 0 1-5.2 0c0-.9.4-1.7 1.1-2.4.1.8.5 1.3 1 1.5-.2-1.2 0-2.2.5-3.2z" />
    </svg>
  );
}

/** Floating chat (RFC 0004). Optional: the page works the same without it. */
export function AssistantBubble({ onShowCalendar, hideBubble = false }: Props) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [failedQuestion, setFailedQuestion] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const bubbleRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // New answers can land below the fold in a long conversation.
  useEffect(() => {
    logEndRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [turns.length, busy, failure]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
    else if (wasOpen.current) bubbleRef.current?.focus(); // back to the button that opened the panel
    wasOpen.current = open;
  }, [open]);

  // Keeps Tab inside the open panel, so keyboard users do not land on the map behind it.
  function trapFocus(event: KeyboardEvent) {
    if (event.key !== 'Tab' || !panelRef.current) return;
    const focusable = panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), textarea');
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    const history: AssistantMessage[] = turns.flatMap((turn) =>
      turn.reply?.answer
        ? [turn.message, { role: 'assistant' as const, content: turn.reply.answer.slice(0, MAX_ASSISTANT_CHARS) }]
        : [turn.message],
    );
    const message: AssistantMessage = { role: 'user', content: question.slice(0, 1000) };
    setTurns((current) => [...current, { message }]);
    setDraft('');
    setFailure(null);
    setFailedQuestion(null);
    setBusy(true);
    try {
      const reply = await askAssistant([...history, message].slice(-10));
      setTurns((current) => current.map((turn, index) => (index === current.length - 1 ? { ...turn, reply } : turn)));
    } catch (error) {
      // Keep the question: it goes back to the box and "Try again" sends it once more.
      setTurns((current) => current.slice(0, -1));
      setDraft(question);
      setFailedQuestion(question);
      setFailure(failureText(error));
    } finally {
      setBusy(false);
    }
  }

  // The audit ZIP takes a while to build; one request at a time, same as the export bar.
  async function download(action: AssistantAction) {
    if (downloading) return;
    setDownloading(true);
    setFailure(null);
    setFailedQuestion(null);
    try {
      const { blob, filename } = await fetchAuditPackage({ area: action.area, start: action.start, end: action.end });
      downloadBlob(blob, filename);
    } catch (error) {
      setFailure(error instanceof ApiClientError ? error.message : 'O download falhou.');
    } finally {
      setDownloading(false);
    }
  }

  if (!open) {
    if (hideBubble) return null;
    return (
      <button ref={bubbleRef} type="button" className="assistant-bubble" aria-label="Pergunte sobre os dados de fogo" onClick={() => setOpen(true)}>
        <ChatIcon />
        <span className="assistant-bubble__label">Pergunte ao firesync</span>
      </button>
    );
  }

  return (
    <section
      ref={panelRef}
      className="assistant-panel"
      role="dialog"
      aria-modal="true"
      aria-label="Assistente de dados de fogo"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
        trapFocus(event);
      }}
    >
      <header className="assistant-panel__head">
        <span className="assistant-panel__avatar" aria-hidden="true">
          <ChatIcon />
        </span>
        <span className="assistant-panel__title">
          <strong>Pergunte ao firesync</strong>
          <small>Dados de fogo da NASA, em palavras simples</small>
        </span>
        <button type="button" className="assistant-panel__close" aria-label="Fechar o assistente" onClick={() => setOpen(false)}>
          ×
        </button>
      </header>
      <div className="assistant-panel__log" aria-live="polite">
        {turns.length === 0 && (
          <ul className="assistant-panel__chips">
            {SUGGESTED_QUESTIONS.map((question) => (
              <li key={question}>
                <button type="button" className="chip" onClick={() => void send(question)}>
                  {question}
                </button>
              </li>
            ))}
          </ul>
        )}
        {turns.map((turn, index) => (
          <div key={index}>
            <p className="assistant-msg assistant-msg--user">{turn.message.content}</p>
            {turn.reply && (
              <div className="assistant-msg">
                <AnswerText text={turn.reply.answer} />
                {turn.reply.sources.length > 0 && (
                  <ul className="assistant-msg__sources" aria-label="Fontes">
                    {turn.reply.sources.map((source) => (
                      <li key={describeSource(source)}>{describeSource(source)}</li>
                    ))}
                  </ul>
                )}
                {turn.reply.notes.map((note) => (
                  <p key={note} className="assistant-msg__note">
                    {note}
                  </p>
                ))}
                {turn.reply.actions.map((action) => (
                  <button
                    key={`${action.type}-${action.area.region_id}-${action.start ?? ''}-${action.end ?? ''}`}
                    type="button"
                    className="chip"
                    disabled={action.type !== 'show_calendar' && downloading}
                    aria-busy={action.type !== 'show_calendar' && downloading}
                    onClick={() => (action.type === 'show_calendar' ? onShowCalendar(action) : void download(action))}
                  >
                    {action.type === 'show_calendar'
                      ? 'Ver no calendário'
                      : downloading
                        ? 'Preparando o pacote de auditoria…'
                        : 'Baixar pacote de auditoria'}
                    {action.label ? ` · ${action.label}` : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && <p className="assistant-msg assistant-msg__note">Pensando…</p>}
        {failure && (
          <p className="assistant-msg assistant-msg__note" role="alert">
            {failure}{' '}
            {failedQuestion && (
              <button type="button" className="chip" onClick={() => void send(failedQuestion)}>
                Tentar de novo
              </button>
            )}
          </p>
        )}
        <div ref={logEndRef} />
      </div>
      <form
        className="assistant-panel__form"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <textarea
          ref={inputRef}
          value={draft}
          maxLength={1000}
          rows={2}
          aria-label="Sua pergunta"
          placeholder="O que você quer acompanhar?"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void send(draft);
            }
          }}
        />
        <button type="submit" className="assistant-panel__send" aria-label="Enviar" disabled={busy || !draft.trim()}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12h13M13 6l6 6-6 6" />
          </svg>
        </button>
      </form>
      <p className="assistant-msg__note">Números do NASA FIRMS (MODIS + VIIRS), harmonizados na escala do VIIRS.</p>
    </section>
  );
}
