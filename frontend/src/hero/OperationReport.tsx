import { useState, type FormEvent } from 'react';
import { ApiClientError } from '../api/client';
import { downloadBlob } from '../export/ExportBar';
import { Icon } from '../ui/Icon';
import type { OpSession, OperationApi } from './operation';

const RETENTION_DAYS = 90; // RFC 0005: os dados ficam 90 dias depois de encerrar, depois são apagados

const when = (iso: string, days = 0) =>
  new Date(Date.parse(iso) + days * 86_400_000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** O erro do relatório em português, dizendo o que fazer. */
function reportError(error: unknown): string {
  if (!(error instanceof ApiClientError)) return 'Sem conexão com o servidor. Tente de novo quando tiver sinal.';
  if (error.code === 'queue_waiting')
    return 'Ainda há envios deste celular esperando sinal. Encerre quando eles subirem, para nada ficar fora do relatório.';
  if (error.code === 'too_many_emails') return 'Esta operação já mandou 20 e-mails hoje. Baixe o relatório e mande por outro caminho.';
  if (error.code === 'email_failed') return 'O e-mail não foi. Tente de novo ou baixe o relatório.';
  if (error.code === 'email_off') return 'O envio por e-mail não está ligado neste servidor. Baixe o relatório.';
  if (error.code === 'invalid_request') return 'Confira os endereços: de 1 a 5, separados por vírgula.';
  if (error.code === 'rate_limited') return error.message;
  if (error.code === 'unauthorized' || error.code === 'forbidden') return 'Esta entrada não baixa mais o relatório desta operação.';
  return 'O servidor não respondeu como esperado. Tente de novo em instantes.';
}

interface Props {
  session: OpSession;
  api: Pick<OperationApi, 'report' | 'email'>;
  /** O servidor manda e-mail; sem isso, o relatório é só para baixar. */
  emailOn: boolean;
  /** Encerra a operação (manda a fila antes). */
  onEnd: () => Promise<void>;
  download?: (blob: Blob, filename: string) => void;
}

// O relatório da operação (RFC 0005, passo 8), só para o comando: o PDF com o resumo para o ROI, o mapa e a linha do
// tempo; o CSV com todos os informes; o envio por e-mail; e encerrar a operação.
export function OperationReport({ session, api, emailOn, onEnd, download = downloadBlob }: Props) {
  const [to, setTo] = useState('');
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await action();
    } catch (problem) {
      setError(reportError(problem));
    } finally {
      setBusy(false);
    }
  };
  const fetchFile = (kind: 'pdf' | 'csv') =>
    void run(async () => {
      const file = await api.report(session, kind);
      download(file.blob, file.filename);
    });
  const send = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const addresses = to.split(/[,;\s]+/).filter(Boolean);
      const result = await api.email(session, addresses);
      setDone(`Relatório enviado para ${result.sent} ${result.sent === 1 ? 'endereço' : 'endereços'}.`);
      setTo('');
    });
  };

  return (
    <div className="hm-op-report">
      <h4>Relatório</h4>
      {session.closed ? (
        <>
          <p>{`Operação encerrada em ${when(session.closed)}.`}</p>
          <p>{`O relatório fica para baixar até ${when(session.closed, RETENTION_DAYS)}. Depois, tudo da operação é apagado.`}</p>
        </>
      ) : (
        <p className="hm-op-report__note">O PDF traz o resumo para o ROI, o mapa dos pontos e a linha do tempo de cada equipe; o CSV, todos os informes.</p>
      )}
      <div className="hm-op-report__files">
        <button type="button" disabled={busy} onClick={() => fetchFile('pdf')}>
          <Icon name="download" size={16} /> Baixar PDF
        </button>
        <button type="button" disabled={busy} onClick={() => fetchFile('csv')}>
          <Icon name="download" size={16} /> Baixar CSV
        </button>
      </div>
      {emailOn && (
        <form className="hm-op-form" onSubmit={send}>
          <label>
            Mandar por e-mail
            <input type="text" inputMode="email" autoComplete="off" value={to} placeholder="nome@orgao.gov.br, outro@…" onChange={(event) => setTo(event.target.value)} />
          </label>
          <p className="hm-op-report__note">Até 5 endereços, separados por vírgula. Eles não ficam guardados.</p>
          <button type="submit" className="hm-op-form__go" disabled={busy || !to.trim()}>
            Enviar
          </button>
        </form>
      )}
      {done && <p role="status">{done}</p>}
      {error && (
        <p className="hm-me-panel__error" role="alert">
          {error}
        </p>
      )}
      {!session.closed &&
        (ending ? (
          <div className="hm-op-leave">
            <p>{`As equipes saem da operação e não mandam mais nada. O relatório fica ${RETENTION_DAYS} dias para baixar; depois, tudo é apagado.`}</p>
            <button type="button" disabled={busy} onClick={() => void run(onEnd)}>
              Confirmar encerramento
            </button>
            <button type="button" onClick={() => setEnding(false)}>
              Cancelar
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setEnding(true)}>
            <Icon name="flag" size={16} /> Encerrar operação
          </button>
        ))}
    </div>
  );
}
