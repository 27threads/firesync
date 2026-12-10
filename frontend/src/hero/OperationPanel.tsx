import { useEffect, useState, type FormEvent } from 'react';
import { ApiClientError } from '../api/client';
import { Icon } from '../ui/Icon';
import { inviteText, joinLink, whatsappUrl, type Joined, type OpRole, type OpSession, type OpTeam, type OperationApi } from './operation';
import { QrImage, QrRelay } from './QrRelay';
import { OperationReport } from './OperationReport';
import type { Waiting } from './useOperation';

const ROLE_LABEL: Record<OpRole, string> = { command: 'Comando', crew: 'Equipe de combate' };

/** O erro da API em português, dizendo o que fazer. */
function errorText(error: unknown): string {
  if (!(error instanceof ApiClientError)) return 'Sem conexão com o servidor. Tente de novo quando tiver sinal.';
  if (error.code === 'invalid_code') return 'Código não encontrado. Confira com quem mandou, letra por letra.';
  if (error.code === 'too_many_attempts')
    return `Muitos códigos errados. Tente de novo em ${Math.max(1, Math.ceil((error.retryAfter ?? 3600) / 60))} min.`;
  if (error.code === 'rate_limited') return error.message;
  if (error.code === 'field_unavailable') return 'O servidor do firesync ainda não recebe operações. Avise a equipe do firesync.';
  if (error.code === 'unauthorized' || error.code === 'forbidden' || error.code === 'operation_not_found')
    return 'Sua entrada nesta operação não vale mais. Peça um código novo ao comando.';
  if (error.code === 'invalid_request') return 'Confira o que foi digitado: o nome vai de 1 a 80 letras.';
  return 'O servidor não respondeu como esperado. Tente de novo em instantes.';
}

const asSession = (joined: Joined): OpSession => ({ operation: joined.operation, team: joined.team, token: joined.token });

// O código de uma equipe, mostrado uma vez: para ditar no rádio, mandar o link no WhatsApp, copiar ou mostrar o QR
// do link (a câmera do outro celular abre o firesync já com o código).
function Invite({ operation, team, code, origin, path }: { operation: string; team: string; code: string; origin: string; path: string }) {
  const [copied, setCopied] = useState(false);
  const link = joinLink(origin, path, code);
  return (
    <section className="hm-op-invite" aria-label={`Código de ${team}`}>
      <p className="hm-op-invite__code">{code}</p>
      <QrImage text={link} label={`QR para entrar como ${team}`} />
      <p className="hm-op-invite__note">O código só aparece agora. Mande já ou anote; para outro, use “Trocar código”.</p>
      <a className="hm-op-invite__wa" href={whatsappUrl(inviteText(operation, team, code, link))} target="_blank" rel="noreferrer">
        Mandar no WhatsApp
      </a>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(link).then(() => setCopied(true));
        }}
      >
        {copied ? 'Link copiado' : 'Copiar link'}
      </button>
      <p className="hm-op-invite__link">{link}</p>
    </section>
  );
}

interface Props {
  session: OpSession | null;
  /** O código que veio no link (#entrar=). */
  initialCode?: string | null;
  /** Por que a pessoa saiu da operação sem pedir (código trocado, operação encerrada). */
  notice?: string | null;
  api: Pick<OperationApi, 'create' | 'join' | 'teams' | 'addTeam' | 'rotate' | 'report' | 'email'>;
  origin: string;
  path: string;
  onSession: (session: OpSession | null) => void;
  onClose: () => void;
  /** Os informes que esperam sinal (linhas F1), quantos itens esperam e o que fazer com o que for lido de outro celular. */
  lines: string[];
  waiting: Waiting;
  onRelay: (lines: string[]) => void;
  /** O servidor manda o relatório por e-mail. */
  reportEmail: boolean;
  /** Encerra a operação (só o comando). */
  onEnd: () => Promise<void>;
}

// A operação compartilhada (RFC 0005): entrar com o código, criar uma operação ou, já dentro, ver as equipes, dar
// o código de cada uma, baixar o relatório e encerrar (só o comando) e sair. Encerrada, fica só o relatório.
export function OperationPanel({ session, initialCode, notice, api, origin, path, onSession, onClose, lines, waiting, onRelay, reportEmail, onEnd }: Props) {
  const [code, setCode] = useState(initialCode ?? '');
  const [name, setName] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamRole, setTeamRole] = useState<OpRole>('crew');
  const [teams, setTeams] = useState<OpTeam[] | null>(null);
  const [invite, setInvite] = useState<{ team: string; code: string } | null>(null);
  const [rotating, setRotating] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isCommand = session?.team.role === 'command';
  // Um link novo com o painel já aberto troca o código do campo.
  useEffect(() => {
    if (initialCode) setCode(initialCode);
  }, [initialCode]);

  const loadTeams = () => {
    if (!session || session.team.role !== 'command' || session.closed) return;
    api.teams(session).then(
      (result) => setTeams(result.teams),
      (problem: unknown) => setError(errorText(problem)),
    );
  };
  useEffect(loadTeams, [session?.token]); // a lista vem de novo só quando muda a sessão

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  };
  const submit = (action: () => Promise<void>) => (event: FormEvent) => {
    event.preventDefault();
    void run(action);
  };

  return (
    <section className="hm-me-panel hm-op-panel" aria-label="Operação">
      <button type="button" className="hm-me-panel__close" onClick={onClose} aria-label="Fechar">
        <Icon name="x" size={16} />
      </button>
      {session ? (
        <>
          <h3>{session.operation.name}</h3>
          {!session.closed && (
            <>
              <p>{`Você entrou como ${session.team.name} (${ROLE_LABEL[session.team.role].toLowerCase()}).`}</p>
              <p>Os pontos e as atualizações que você marcar vão para todos da operação.</p>
            </>
          )}
          {invite && !session.closed && <Invite operation={session.operation.name} team={invite.team} code={invite.code} origin={origin} path={path} />}
          {isCommand && !session.closed && (
            <>
              <h4>Equipes</h4>
              {teams && (
                <ul className="hm-op-teams">
                  {teams.map((team) => (
                    <li key={team.id}>
                      <span>
                        {team.name} <small>{ROLE_LABEL[team.role]}</small>
                      </span>
                      {team.id !== session.team.id &&
                        (rotating === team.id ? (
                          <span className="hm-op-teams__confirm">
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Confirmar troca do código de ${team.name}`}
                              onClick={() =>
                                void run(async () => {
                                  const result = await api.rotate(session, team.id);
                                  setInvite({ team: result.team.name, code: result.code });
                                  setRotating(null);
                                })
                              }
                            >
                              Confirmar troca
                            </button>
                            <button type="button" onClick={() => setRotating(null)}>
                              Cancelar
                            </button>
                          </span>
                        ) : (
                          <button type="button" aria-label={`Trocar código de ${team.name}`} onClick={() => setRotating(team.id)}>
                            Trocar código
                          </button>
                        ))}
                    </li>
                  ))}
                </ul>
              )}
              {rotating && <p className="hm-op-panel__hint">Os celulares que entraram com o código atual saem da operação.</p>}
              <form
                className="hm-op-form"
                onSubmit={submit(async () => {
                  const result = await api.addTeam(session, teamName.trim(), teamRole);
                  setInvite({ team: result.team.name, code: result.code });
                  setTeamName('');
                  loadTeams();
                })}
              >
                <label>
                  Nome da equipe
                  <input value={teamName} maxLength={40} placeholder="Ex.: Equipe 3, Viatura 12" onChange={(event) => setTeamName(event.target.value)} />
                </label>
                <label>
                  Papel
                  <select value={teamRole} onChange={(event) => setTeamRole(event.target.value as OpRole)}>
                    <option value="crew">Equipe de combate</option>
                    <option value="command">Comando</option>
                  </select>
                </label>
                <button type="submit" className="hm-op-form__go" disabled={busy || !teamName.trim()}>
                  Adicionar equipe
                </button>
              </form>
            </>
          )}
          {isCommand && <OperationReport session={session} api={api} emailOn={reportEmail} onEnd={onEnd} />}
          {!session.closed && <QrRelay lines={lines} waiting={waiting} onRelay={onRelay} />}
          {error && (
            <p className="hm-me-panel__error" role="alert">
              {error}
            </p>
          )}
          {leaving ? (
            <div className="hm-op-leave">
              <p>
                {session.closed
                  ? 'Os pontos da operação somem deste celular, e ele não baixa mais o relatório.'
                  : 'Este celular sai da operação e os pontos dela somem daqui. Para voltar, precisa do código.'}
              </p>
              <button type="button" onClick={() => onSession(null)}>
                Confirmar saída
              </button>
              <button type="button" onClick={() => setLeaving(false)}>
                Cancelar
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setLeaving(true)}>
              <Icon name="x" size={16} /> Sair da operação
            </button>
          )}
        </>
      ) : (
        <>
          <h3>Operação</h3>
          {notice && (
            <p className="hm-op-panel__notice" role="status">
              {notice}
            </p>
          )}
          <p>Numa operação, o comando e as equipes veem os pontos e as atualizações uns dos outros.</p>
          <form
            className="hm-op-form"
            onSubmit={submit(async () => {
              onSession(asSession(await api.join(code.trim())));
            })}
          >
            <label>
              Código da equipe
              <input value={code} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="Ex.: RPT7 K4XQ" onChange={(event) => setCode(event.target.value)} />
            </label>
            <button type="submit" className="hm-op-form__go" disabled={busy || !code.trim()}>
              Entrar
            </button>
          </form>
          <form
            className="hm-op-form"
            onSubmit={submit(async () => {
              const created = await api.create(name.trim());
              if (created.code) setInvite({ team: created.team.name, code: created.code });
              onSession(asSession(created));
            })}
          >
            <label>
              Nome da operação
              <input value={name} maxLength={80} placeholder="Ex.: Serra do Rio Preto" onChange={(event) => setName(event.target.value)} />
            </label>
            <button type="submit" disabled={busy || !name.trim()}>
              Criar operação
            </button>
          </form>
          {error && (
            <p className="hm-me-panel__error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
