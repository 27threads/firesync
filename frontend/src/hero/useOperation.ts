import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ApiClientError } from '../api/client';
import {
  afterSync,
  batchOf,
  codeFromHash,
  emptyOutbox,
  loadOutbox,
  loadSession,
  mergeState,
  operationApi,
  saveOutbox,
  saveSession,
  type OpSession,
  type OperationApi,
  type Outbox,
  waitingCount,
} from './operation';
import type { Pin } from './pins';

/** A cada quanto o mapa pergunta o que mudou na operação (RFC 0005: 30 s, sem websocket). */
export const SYNC_EVERY_MS = 30_000;

const LEFT = 'Você saiu da operação: o código desta equipe foi trocado ou a operação foi encerrada. Peça um código novo ao comando.';

/** Quantos itens esperam na fila e se a última tentativa de mandar falhou (sem sinal ou servidor fora). */
export interface Waiting {
  count: number;
  failed: boolean;
}

/**
 * A operação deste celular: a sessão, a fila do que mudou aqui e a consulta do que mudou no servidor. Manda a fila
 * e pergunta o estado ao entrar, a cada 30 s com a página aberta, logo depois de cada mudança e quando a rede volta.
 * Sem sinal, a fila fica no aparelho e vai na próxima vez.
 */
export function useOperation(
  setPins: Dispatch<SetStateAction<Pin[]>>,
  storage: Storage = window.localStorage,
  api: Pick<OperationApi, 'send' | 'state'> = operationApi,
  everyMs = SYNC_EVERY_MS,
) {
  const [session, setSessionState] = useState<OpSession | null>(() => loadSession(storage));
  const [notice, setNotice] = useState<string | null>(null);
  const current = useRef(session);
  const outbox = useRef<Outbox>(loadOutbox(storage));
  // Cópia da fila para a tela (o QR dos informes e o selo "esperando sinal").
  const [box, setBox] = useState<Outbox>(outbox.current);
  const [failed, setFailed] = useState(false);
  const since = useRef<string | null>(null);
  const running = useRef(false);
  const again = useRef(false);

  const setSession = useCallback(
    (next: OpSession | null) => {
      saveSession(storage, next);
      current.current = next;
      since.current = null;
      if (!next) {
        outbox.current = emptyOutbox;
        saveOutbox(storage, emptyOutbox);
        setBox(emptyOutbox);
        setFailed(false);
        setPins((list) => list.filter((pin) => !pin.op));
      }
      setNotice(null);
      setSessionState(next);
    },
    [storage, setPins],
  );

  const sync = useCallback(async (): Promise<void> => {
    const s = current.current;
    if (!s) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      for (let batch = batchOf(outbox.current); batch; batch = batchOf(outbox.current)) {
        const sent = outbox.current;
        const result = await api.send(s, batch);
        outbox.current = afterSync(outbox.current, result, sent);
        saveOutbox(storage, outbox.current);
        setBox(outbox.current);
        if (outbox.current === sent) break;
      }
      setFailed(false);
      const state = await api.state(s, since.current);
      if (current.current?.token !== s.token) return;
      since.current = state.server_time;
      setPins((list) => mergeState(list, state, s.operation.id, outbox.current));
    } catch (error) {
      if (error instanceof ApiClientError && ['unauthorized', 'forbidden', 'operation_not_found'].includes(error.code)) {
        setSession(null);
        setNotice(LEFT);
      }
      // Outro erro (sem sinal, servidor fora): a fila continua no aparelho e vai na próxima consulta.
      else setFailed(true);
    } finally {
      running.current = false;
    }
    if (again.current) {
      again.current = false;
      await sync();
    }
  }, [api, storage, setPins, setSession]);

  useEffect(() => {
    if (!session) return undefined;
    void sync();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void sync();
    }, everyMs);
    // A rede voltou: manda já o que esperava, sem esperar a próxima consulta.
    const back = () => void sync();
    window.addEventListener('online', back);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', back);
    };
  }, [session?.token, sync, everyMs]); // só a troca de sessão reinicia a consulta

  /** Põe uma mudança na fila (guardada no aparelho) e tenta mandar já. */
  const queue = useCallback(
    (change: (box: Outbox) => Outbox) => {
      outbox.current = change(outbox.current);
      saveOutbox(storage, outbox.current);
      setBox(outbox.current);
      void sync();
    },
    [storage, sync],
  );

  const waiting: Waiting = { count: waitingCount(box), failed };
  return { session, setSession, notice, queue, sync, outbox: box, waiting };
}

/**
 * O código do link de entrada (#entrar=CÓDIGO): ao abrir a página e quando o link chega com ela já aberta (o
 * navegador só troca o #). O código sai da barra de endereço logo em seguida. Devolve o código e como esquecê-lo.
 */
export function useJoinCode(): [string | null, () => void] {
  // Ler não muda nada (o React pode chamar a leitura duas vezes); tirar o código da barra fica no efeito.
  const [code, setCode] = useState<string | null>(() => codeFromHash(window.location.hash));
  useEffect(() => {
    const take = () => {
      const next = codeFromHash(window.location.hash);
      if (!next) return;
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      setCode(next);
    };
    take();
    window.addEventListener('hashchange', take);
    return () => window.removeEventListener('hashchange', take);
  }, []);
  return [code, () => setCode(null)];
}
