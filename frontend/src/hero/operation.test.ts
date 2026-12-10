import {
  OUTBOX_KEY,
  SESSION_KEY,
  afterSync,
  batchOf,
  canEdit,
  codeFromHash,
  emptyOutbox,
  inviteText,
  joinLink,
  loadOutbox,
  loadSession,
  mergeState,
  queuePoint,
  queueRelay,
  queueReport,
  saveOutbox,
  saveSession,
  waitingCount,
  whatsappUrl,
  type OpSession,
  type OpState,
} from './operation';
import { loadPins, savePins, type Pin } from './pins';

const command: OpSession = {
  operation: { id: 'op-1', name: 'Serra do Rio Preto' },
  team: { id: 'team-c', name: 'Comando', role: 'command' },
  token: 'tok-c',
};
const crew: OpSession = { ...command, team: { id: 'team-3', name: 'Equipe 3', role: 'crew' }, token: 'tok-3' };

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    clear: () => data.clear(),
    key: () => null,
    get length() {
      return data.size;
    },
  };
}

describe('sessão da operação no aparelho', () => {
  it('guarda, lê de volta e apaga ao sair', () => {
    const storage = memory();
    expect(loadSession(storage)).toBeNull();
    saveSession(storage, command);
    expect(loadSession(storage)).toEqual(command);
    saveSession(storage, null);
    expect(storage.getItem(SESSION_KEY)).toBeNull();
  });

  it('o que estiver estragado no aparelho vale como fora da operação', () => {
    const storage = memory();
    storage.setItem(SESSION_KEY, '{"token": 3}');
    expect(loadSession(storage)).toBeNull();
    storage.setItem(SESSION_KEY, 'não é json');
    expect(loadSession(storage)).toBeNull();
  });
});

describe('link e convite', () => {
  it('o código vem do fim do link (#entrar=), que não vai ao servidor', () => {
    expect(codeFromHash('#entrar=RPT7K4XQ')).toBe('RPT7K4XQ');
    expect(codeFromHash('#entrar=rpt7-k4xq')).toBe('rpt7-k4xq');
    expect(codeFromHash('#mapa')).toBeNull();
    expect(codeFromHash('#entrar=<script>')).toBeNull();
    expect(codeFromHash('')).toBeNull();
  });

  it('o link leva à página com o código no fim, sem espaço', () => {
    expect(joinLink('https://firesync.nogranlabs.com.br', '/', 'RPT7 K4XQ')).toBe('https://firesync.nogranlabs.com.br/#entrar=RPT7K4XQ');
    expect(joinLink('https://firesync.nogranlabs.com.br', '/en/', 'RPT7 K4XQ')).toBe('https://firesync.nogranlabs.com.br/en/#entrar=RPT7K4XQ');
  });

  it('o convite diz a operação, a equipe, o código e o link, para mandar no WhatsApp', () => {
    const text = inviteText('Serra do Rio Preto', 'Equipe 3', 'RPT7 K4XQ', 'https://x/#entrar=RPT7K4XQ');
    expect(text).toContain('Serra do Rio Preto');
    expect(text).toContain('Equipe 3');
    expect(text).toContain('RPT7 K4XQ');
    expect(text).toContain('https://x/#entrar=RPT7K4XQ');
    expect(whatsappUrl('a b&c')).toBe('https://wa.me/?text=a%20b%26c');
  });
});

describe('fila de envio', () => {
  const pin: Pin = { id: 'p-1', lat: -15.79, lon: -47.88, kind: 'team', name: 'Equipe 3', op: { id: 'op-1', teamId: 'team-3', team: 'Equipe 3' } };

  it('o ponto entra uma vez só, com a posição e a hora mais novas', () => {
    let box = queuePoint(emptyOutbox, pin, '2026-12-10T14:00:00.000Z');
    box = queuePoint(box, { ...pin, lat: -15.8 }, '2026-12-10T14:05:00.000Z');
    expect(Object.values(box.points)).toEqual([
      { id: 'p-1', type: 'team', name: 'Equipe 3', lat: -15.8, lon: -47.88, at: '2026-12-10T14:05:00.000Z' },
    ]);
  });

  it('o ponto sem nome vai sem nome', () => {
    const box = queuePoint(emptyOutbox, { ...pin, name: undefined }, '2026-12-10T14:00:00.000Z');
    expect(box.points['p-1'].name).toBeUndefined();
  });

  it('a atualização vira informe com status e comentário; vazio não vai', () => {
    const box = queueReport(emptyOutbox, 'p-1', { id: 'u-1', at: '2026-12-10T14:06:00.000Z', status: 'em_combate', text: '' });
    expect(box.reports['u-1']).toEqual({ id: 'u-1', point_id: 'p-1', at: '2026-12-10T14:06:00.000Z', status: 'em_combate' });
    const withText = queueReport(box, 'p-1', { id: 'u-2', at: '2026-12-10T14:07:00.000Z', status: null, text: 'Aceiro pronto' });
    expect(withText.reports['u-2']).toEqual({ id: 'u-2', point_id: 'p-1', at: '2026-12-10T14:07:00.000Z', text: 'Aceiro pronto' });
  });

  it('o lote leva os pontos antes dos informes, até o limite', () => {
    let box = emptyOutbox;
    for (let i = 0; i < 3; i += 1) box = queuePoint(box, { ...pin, id: `p-${i}` }, '2026-12-10T14:00:00.000Z');
    box = queueReport(box, 'p-0', { id: 'u-1', at: '2026-12-10T14:06:00.000Z', status: 'controlado', text: '' });
    expect(batchOf(box, 2)).toEqual({ points: [box.points['p-0'], box.points['p-1']], reports: [], compact: [] });
    expect(batchOf(box)!.reports).toEqual([box.reports['u-1']]);
    expect(batchOf(emptyOutbox)).toBeNull();
  });

  it('o que o servidor respondeu sai da fila, aceito ou recusado; o resto fica', () => {
    let box = queuePoint(emptyOutbox, pin, '2026-12-10T14:00:00.000Z');
    box = queuePoint(box, { ...pin, id: 'p-2' }, '2026-12-10T14:00:00.000Z');
    box = queueReport(box, 'p-1', { id: 'u-1', at: '2026-12-10T14:06:00.000Z', status: 'controlado', text: '' });
    const after = afterSync(box, { server_time: 'x', accepted: ['p-1', 'u-1'], rejected: [{ id: 'nada', reason: 'invalid' }] });
    expect(Object.keys(after.points)).toEqual(['p-2']);
    expect(after.reports).toEqual({});
  });

  it('a mudança feita durante o envio não sai da fila com a resposta do envio antigo', () => {
    const sent = queuePoint(emptyOutbox, pin, '2026-12-10T14:00:00.000Z');
    const changed = queuePoint(sent, { ...pin, lat: -16 }, '2026-12-10T14:01:00.000Z');
    expect(afterSync(changed, { server_time: 'x', accepted: ['p-1'], rejected: [] }, sent).points['p-1'].lat).toBe(-16);
  });

  it('a linha recebida de outro celular entra uma vez, vai no lote e sai com o id do informe', () => {
    const line = 'F1|a1b2c3|Pyp8Hp1LTiqMHwobLD1OXw|exwtPk9QRheImaq7zN3u_w|tpuag0|-10|-55|s1|';
    let box = queueRelay(emptyOutbox, [line, line]);
    expect(box.compact).toEqual({ '7b1c2d3e-4f50-4617-8899-aabbccddeeff': line });
    box = queuePoint(box, pin, '2026-12-10T14:00:00.000Z');
    expect(batchOf(box)).toEqual({ points: [box.points['p-1']], reports: [], compact: [line] });
    expect(batchOf(box, 1)).toEqual({ points: [box.points['p-1']], reports: [], compact: [] });
    expect(afterSync(box, { server_time: 'x', accepted: ['7b1c2d3e-4f50-4617-8899-aabbccddeeff'], rejected: [] }).compact).toEqual({});
  });

  it('conta o que espera na fila', () => {
    let box = queuePoint(emptyOutbox, pin, '2026-12-10T14:00:00.000Z');
    box = queueReport(box, 'p-1', { id: 'u-1', at: '2026-12-10T14:06:00.000Z', status: 'controlado', text: '' });
    expect(waitingCount(box)).toBe(2);
    expect(waitingCount(emptyOutbox)).toBe(0);
  });

  it('o informe leva os campos com as chaves da API', () => {
    const box = queueReport(emptyOutbox, 'p-1', { id: 'u-9', at: '2026-12-10T14:06:00.000Z', status: 'em_combate', text: '', fields: { behavior: 'copa', reinforcement: ['agua'] } });
    expect(box.reports['u-9']).toEqual({ id: 'u-9', point_id: 'p-1', at: '2026-12-10T14:06:00.000Z', status: 'em_combate', behavior: 'copa', reinforcement: ['agua'] });
  });

  it('a fila fica no aparelho', () => {
    const storage = memory();
    expect(loadOutbox(storage)).toEqual(emptyOutbox);
    const box = queuePoint(emptyOutbox, pin, '2026-12-10T14:00:00.000Z');
    saveOutbox(storage, box);
    expect(loadOutbox(storage)).toEqual(box);
    storage.setItem(OUTBOX_KEY, '[]');
    expect(loadOutbox(storage)).toEqual(emptyOutbox);
    storage.setItem(OUTBOX_KEY, JSON.stringify({ points: {}, reports: {} }));
    expect(loadOutbox(storage).compact).toEqual({});
  });
});

describe('o que chega do servidor', () => {
  const state: OpState = {
    server_time: '2026-12-10T14:10:00Z',
    teams: [
      { id: 'team-c', name: 'Comando', role: 'command' },
      { id: 'team-4', name: 'Equipe 4', role: 'crew' },
    ],
    points: [
      { id: 'p-4', team_id: 'team-4', type: 'team', name: null, lat: -15.7, lon: -47.9, at: '2026-12-10T14:00:00Z', received_at: '2026-12-10T14:01:00Z' },
      { id: 'p-c', team_id: 'team-c', type: 'command', name: 'Base', lat: -15.6, lon: -47.8, at: '2026-12-10T13:00:00Z', received_at: '2026-12-10T13:01:00Z' },
      { id: 'p-f', team_id: 'team-c', type: 'planned_front', name: null, lat: -15.5, lon: -47.7, at: '2026-12-10T13:00:00Z', received_at: '2026-12-10T13:01:00Z' },
    ],
    reports: [
      { id: 'r-2', point_id: 'p-4', team_id: 'team-4', at: '2026-12-10T14:05:00Z', received_at: '2026-12-10T14:06:00Z', text: 'Aceiro pronto' },
      { id: 'r-1', point_id: 'p-4', team_id: 'team-4', at: '2026-12-10T14:02:00Z', received_at: '2026-12-10T14:06:00Z', status: 'em_combate', behavior: 'rapido', people: 9 },
    ],
  };
  const local: Pin = { id: 'meu', lat: 1, lon: 2, kind: 'team' };

  it('os pontos das outras equipes entram no mapa, com quem lançou e as atualizações em ordem', () => {
    const pins = mergeState([local], state, 'op-1', emptyOutbox);
    expect(pins.map((pin) => pin.id)).toEqual(['meu', 'p-4', 'p-c', 'p-f']);
    const [, team4, base, front] = pins;
    expect(team4).toMatchObject({ kind: 'team', lat: -15.7, lon: -47.9, op: { id: 'op-1', teamId: 'team-4', team: 'Equipe 4' } });
    expect(team4.name).toBeUndefined();
    expect(team4.updates).toEqual([
      { id: 'r-1', at: '2026-12-10T14:02:00Z', status: 'em_combate', text: '', team: 'Equipe 4', fields: { behavior: 'rapido', people: 9 } },
      { id: 'r-2', at: '2026-12-10T14:05:00Z', status: null, text: 'Aceiro pronto', team: 'Equipe 4' },
    ]);
    expect(base).toMatchObject({ kind: 'command', name: 'Base' });
    expect(front).toMatchObject({ kind: 'planned_front', op: { teamId: 'team-c', team: 'Comando' } });
  });

  it('juntar de novo não repete atualização, e o ponto movido no servidor se move aqui', () => {
    const once = mergeState([], state, 'op-1', emptyOutbox);
    const moved = { ...state, points: [{ ...state.points[0], lat: -15.75 }], reports: [state.reports[0]] };
    const twice = mergeState(once, moved, 'op-1', emptyOutbox);
    const team4 = twice.find((pin) => pin.id === 'p-4')!;
    expect(team4.lat).toBe(-15.75);
    expect(team4.updates).toHaveLength(2);
  });

  it('o ponto mudado aqui e ainda na fila não volta para a versão do servidor', () => {
    const mine: Pin = { id: 'p-4', lat: -10, lon: -40, kind: 'team', op: { id: 'op-1', teamId: 'team-4', team: 'Equipe 4' } };
    const box = queuePoint(emptyOutbox, mine, '2026-12-10T14:20:00Z');
    const pins = mergeState([mine], state, 'op-1', box);
    expect(pins.find((pin) => pin.id === 'p-4')).toMatchObject({ lat: -10, lon: -40 });
    expect(pins.find((pin) => pin.id === 'p-4')!.updates).toHaveLength(2); // os informes entram mesmo assim
  });

  it('o ponto e as atualizações da operação ficam salvos no aparelho, com quem lançou', () => {
    const storage = memory();
    const pins = mergeState([], state, 'op-1', emptyOutbox);
    savePins(storage, pins);
    expect(loadPins(storage)).toEqual(pins);
  });
});

describe('quem muda cada ponto', () => {
  const ofTeam4: Pin = { id: 'p-4', lat: 0, lon: 0, kind: 'team', op: { id: 'op-1', teamId: 'team-4', team: 'Equipe 4' } };

  it('o ponto só deste aparelho, qualquer um; o da operação, a equipe que lançou e o comando', () => {
    expect(canEdit({ id: 'x', lat: 0, lon: 0, kind: 'team' }, null)).toBe(true);
    expect(canEdit(ofTeam4, command)).toBe(true);
    expect(canEdit(ofTeam4, crew)).toBe(false);
    expect(canEdit(ofTeam4, { ...crew, team: { ...crew.team, id: 'team-4' } })).toBe(true);
    expect(canEdit(ofTeam4, null)).toBe(false);
  });
});
