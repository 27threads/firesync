import { act, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { ApiClientError } from '../api/client';
import { compactReportId } from './compact';
import { OUTBOX_KEY, SESSION_KEY, queuePoint, queueRelay, type OpSession, type OpState } from './operation';
import type { Pin } from './pins';
import { useJoinCode, useOperation } from './useOperation';

const crew: OpSession = {
  operation: { id: 'op-1', name: 'Serra do Rio Preto' },
  team: { id: 'team-3', name: 'Equipe 3', role: 'crew' },
  token: 'tok-3',
};
const state: OpState = {
  server_time: '2026-12-10T14:10:00Z',
  teams: [{ id: 'team-4', name: 'Equipe 4', role: 'crew' }],
  points: [{ id: 'p-4', team_id: 'team-4', type: 'team', name: null, lat: -15.7, lon: -47.9, at: '2026-12-10T14:00:00Z', received_at: '2026-12-10T14:01:00Z' }],
  reports: [],
};
const mine: Pin = { id: 'p-3', lat: -15.8, lon: -47.8, kind: 'team', op: { id: 'op-1', teamId: 'team-3', team: 'Equipe 3' } };
const local: Pin = { id: 'só-aqui', lat: 1, lon: 2, kind: 'command' };

function setup(session: OpSession | null, api = { send: vi.fn(), state: vi.fn(), close: vi.fn() }) {
  window.localStorage.clear();
  if (session) window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  api.send.mockImplementation(async (_s, batch: { points: { id: string }[]; reports: { id: string }[]; compact: string[] }) => ({
    server_time: 'x',
    accepted: [...batch.points, ...batch.reports].map((item) => item.id).concat(batch.compact.map(compactReportId)),
    rejected: [],
  }));
  api.state.mockResolvedValue(state);
  const hook = renderHook(() => {
    const [pins, setPins] = useState<Pin[]>([local, mine]);
    return { pins, ...useOperation(setPins, window.localStorage, api, 3_600_000) };
  });
  return { api, hook };
}

describe('operação: envio e consulta', () => {
  it('ao entrar, traz o que as outras equipes marcaram; a consulta seguinte pede só o que mudou', async () => {
    const { api, hook } = setup(crew);
    await waitFor(() => expect(hook.result.current.pins.map((pin) => pin.id)).toEqual(['só-aqui', 'p-3', 'p-4']));
    expect(api.state).toHaveBeenLastCalledWith(crew, null);
    await act(() => hook.result.current.sync());
    expect(api.state).toHaveBeenLastCalledWith(crew, '2026-12-10T14:10:00Z');
  });

  it('o que muda aqui vai na hora para o servidor e sai da fila quando ele confirma', async () => {
    const { api, hook } = setup(crew);
    await waitFor(() => expect(api.state).toHaveBeenCalled());
    await act(async () => hook.result.current.queue((box) => queuePoint(box, mine, '2026-12-10T14:20:00Z')));
    await waitFor(() => expect(api.send).toHaveBeenCalledWith(crew, { points: [expect.objectContaining({ id: 'p-3', lat: -15.8 })], reports: [], compact: [] }));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(OUTBOX_KEY)!).points).toEqual({}));
  });

  it('sem sinal, a fila fica no aparelho para a próxima vez', async () => {
    const { api, hook } = setup(crew);
    await waitFor(() => expect(api.state).toHaveBeenCalled());
    api.send.mockRejectedValue(new TypeError('Failed to fetch'));
    await act(async () => hook.result.current.queue((box) => queuePoint(box, mine, '2026-12-10T14:20:00Z')));
    await waitFor(() => expect(api.send).toHaveBeenCalled());
    expect(Object.keys(JSON.parse(window.localStorage.getItem(OUTBOX_KEY)!).points)).toEqual(['p-3']);
    expect(hook.result.current.session).toEqual(crew);
    await waitFor(() => expect(hook.result.current.waiting).toEqual({ count: 1, failed: true }));
  });

  it('quando a rede volta, manda o que esperava sem esperar a próxima consulta', async () => {
    const { api, hook } = setup(crew);
    await waitFor(() => expect(api.state).toHaveBeenCalled());
    const working = api.send.getMockImplementation()!;
    api.send.mockRejectedValue(new TypeError('Failed to fetch'));
    await act(async () => hook.result.current.queue((box) => queuePoint(box, mine, '2026-12-10T14:20:00Z')));
    await waitFor(() => expect(hook.result.current.waiting.failed).toBe(true));
    api.send.mockImplementation(working);
    await act(async () => window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(hook.result.current.waiting).toEqual({ count: 0, failed: false }));
  });

  it('a linha lida no QR de outro celular vai no lote e sai da fila quando o servidor aceita', async () => {
    const { api, hook } = setup(crew);
    await waitFor(() => expect(api.state).toHaveBeenCalled());
    const line = 'F1|a1b2c3|Pyp8Hp1LTiqMHwobLD1OXw|exwtPk9QRheImaq7zN3u_w|tpuag0|-10|-55|s1|';
    await act(async () => hook.result.current.queue((box) => queueRelay(box, [line])));
    await waitFor(() => expect(api.send).toHaveBeenCalledWith(crew, { points: [], reports: [], compact: [line] }));
    await waitFor(() => expect(hook.result.current.waiting.count).toBe(0));
  });

  it('código trocado ou operação encerrada: sai da operação, tira os pontos dela e avisa por quê', async () => {
    const api = { send: vi.fn(), state: vi.fn(), close: vi.fn() };
    const { hook } = setup(crew, api);
    await waitFor(() => expect(hook.result.current.pins).toHaveLength(3));
    api.state.mockRejectedValue(new ApiClientError(401, 'unauthorized', null, 'Invalid session.'));
    await act(() => hook.result.current.sync());
    expect(hook.result.current.session).toBeNull();
    expect(hook.result.current.notice).toMatch(/código desta equipe foi trocado ou a operação foi encerrada/);
    expect(hook.result.current.pins).toEqual([local]);
    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('sair por vontade própria também tira os pontos da operação e esvazia a fila; fora dela, nada vai ao servidor', async () => {
    const { api, hook } = setup(crew);
    await waitFor(() => expect(api.state).toHaveBeenCalled());
    act(() => hook.result.current.setSession(null));
    expect(hook.result.current.pins).toEqual([local]);
    expect(hook.result.current.notice).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(OUTBOX_KEY)!)).toEqual({ points: {}, reports: {}, compact: {} });
    api.state.mockClear();
    await act(() => hook.result.current.sync());
    expect(api.state).not.toHaveBeenCalled();
  });
});

describe('link de entrada (#entrar=)', () => {
  it('lê o código ao abrir e quando o link chega com a página já aberta, e tira o código da barra', () => {
    window.history.replaceState(null, '', '/?x=1#entrar=RPT7K4XQ');
    const hook = renderHook(() => useJoinCode());
    expect(hook.result.current[0]).toBe('RPT7K4XQ');
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?x=1');
    act(() => hook.result.current[1]());
    expect(hook.result.current[0]).toBeNull();
    act(() => {
      window.history.replaceState(null, '', '/#entrar=ABCDEFGH');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(hook.result.current[0]).toBe('ABCDEFGH');
    expect(window.location.hash).toBe('');
  });
});

describe('encerrar a operação', () => {
  const command: OpSession = { ...crew, team: { id: 'team-c', name: 'Comando', role: 'command' }, token: 'tok-c' };

  it('manda a fila antes, guarda que encerrou e para de consultar; o e-mail continua como estava', async () => {
    const { api, hook } = setup(command);
    await waitFor(() => expect(api.state).toHaveBeenCalled());
    api.state.mockResolvedValue({ ...state, report_email: true });
    await act(() => hook.result.current.sync());
    expect(hook.result.current.reportEmail).toBe(true);
    api.close.mockResolvedValue({ closed_at: '2026-12-10T19:00:00Z', delete_after: '2027-03-10T19:00:00Z' });
    await act(async () => hook.result.current.queue((box) => queuePoint(box, mine, '2026-12-10T14:20:00Z')));
    const calls = api.state.mock.calls.length;
    await act(() => hook.result.current.close());
    expect(api.send).toHaveBeenCalled();
    expect(api.close).toHaveBeenCalledWith(command);
    const closed = { ...command, closed: '2026-12-10T19:00:00Z', reportEmail: true };
    expect(hook.result.current.session).toEqual(closed);
    expect(JSON.parse(window.localStorage.getItem(SESSION_KEY)!)).toEqual(closed);
    expect(hook.result.current.pins.map((pin) => pin.id)).toContain('p-4'); // os pontos ficam para ver
    await act(() => hook.result.current.sync());
    expect(api.state.mock.calls.length).toBe(calls + 1); // a última consulta, antes de encerrar; depois, nenhuma
  });

  it('com envios esperando sinal, não encerra: o que falta ficaria fora do relatório', async () => {
    const { api, hook } = setup(command);
    await waitFor(() => expect(api.state).toHaveBeenCalled());
    api.send.mockRejectedValue(new TypeError('Failed to fetch'));
    await act(async () => hook.result.current.queue((box) => queuePoint(box, mine, '2026-12-10T14:20:00Z')));
    await expect(act(() => hook.result.current.close())).rejects.toMatchObject({ code: 'queue_waiting' });
    expect(api.close).not.toHaveBeenCalled();
    expect(hook.result.current.session).toEqual(command);
  });

  it('a operação já encerrada não consulta nada ao abrir o mapa', async () => {
    const { api } = setup({ ...command, closed: '2026-12-10T19:00:00Z' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.state).not.toHaveBeenCalled();
    expect(api.send).not.toHaveBeenCalled();
  });
});
