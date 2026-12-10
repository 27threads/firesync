import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ApiClientError } from '../api/client';
import { OperationPanel } from './OperationPanel';
import type { OpSession } from './operation';

const command: OpSession = {
  operation: { id: 'op-1', name: 'Serra do Rio Preto' },
  team: { id: 'team-c', name: 'Comando', role: 'command' },
  token: 'tok-c',
};

function fakeApi() {
  return {
    create: vi.fn(async (name: string) => ({ ...command, operation: { id: 'op-1', name }, code: 'RPT7 K4XQ' })),
    join: vi.fn(async () => ({ ...command, team: { id: 'team-3', name: 'Equipe 3', role: 'crew' as const }, token: 'tok-3' })),
    teams: vi.fn(async () => ({ teams: [command.team, { id: 'team-3', name: 'Equipe 3', role: 'crew' as const }] })),
    addTeam: vi.fn(async (_s: OpSession, name: string) => ({ team: { id: 'team-4', name, role: 'crew' as const }, code: 'ABCD EFGH' })),
    rotate: vi.fn(async () => ({ team: { id: 'team-3', name: 'Equipe 3', role: 'crew' as const }, code: 'NEWC ODE2' })),
    report: vi.fn(async () => ({ blob: new Blob(['x']), filename: 'r.pdf' })),
    email: vi.fn(async () => ({ sent: 1 })),
  };
}

const LINE = 'F1|a1b2c3|Pyp8Hp1LTiqMHwobLD1OXw|exwtPk9QRheImaq7zN3u_w|tpuag0|-10|-55|s1|';

function renderPanel(
  session: OpSession | null,
  extra: { initialCode?: string; notice?: string; lines?: string[]; waiting?: { count: number; failed: boolean } } = {},
) {
  const api = fakeApi();
  const props = {
    session,
    api,
    origin: 'https://firesync.test',
    path: '/',
    onSession: vi.fn(),
    onClose: vi.fn(),
    lines: [],
    waiting: { count: 0, failed: false },
    onRelay: vi.fn(),
    reportEmail: false,
    onEnd: vi.fn(async () => undefined),
    ...extra,
  };
  const view = render(<OperationPanel {...props} />);
  return { api, props, view };
}

describe('painel da operação', () => {
  it('fora da operação: entra com o código digitado e guarda a sessão da equipe', async () => {
    const { api, props } = renderPanel(null);
    fireEvent.change(screen.getByLabelText('Código da equipe'), { target: { value: 'rpt7 k4xq' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Entrar' })));
    expect(api.join).toHaveBeenCalledWith('rpt7 k4xq');
    expect(props.onSession).toHaveBeenCalledWith({
      operation: command.operation,
      team: { id: 'team-3', name: 'Equipe 3', role: 'crew' },
      token: 'tok-3',
    });
  });

  it('o código que veio pelo link já aparece no campo, mesmo com o painel já aberto', () => {
    const { props, view } = renderPanel(null, { initialCode: 'RPT7K4XQ' });
    expect(screen.getByLabelText('Código da equipe')).toHaveValue('RPT7K4XQ');
    view.rerender(<OperationPanel {...props} initialCode="ABCDEFGH" />);
    expect(screen.getByLabelText('Código da equipe')).toHaveValue('ABCDEFGH');
  });

  it('código errado, muitas tentativas ou sem sinal: diz o que houve, em português', async () => {
    const { api } = renderPanel(null);
    fireEvent.change(screen.getByLabelText('Código da equipe'), { target: { value: 'XXXX XXXX' } });
    api.join.mockRejectedValueOnce(new ApiClientError(401, 'invalid_code', null, 'Unknown code.'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Entrar' })));
    expect(screen.getByRole('alert')).toHaveTextContent('Código não encontrado');
    api.join.mockRejectedValueOnce(new ApiClientError(429, 'too_many_attempts', 1800, 'Too many wrong codes.'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Entrar' })));
    expect(screen.getByRole('alert')).toHaveTextContent('Muitos códigos errados. Tente de novo em 30 min.');
    api.join.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Entrar' })));
    expect(screen.getByRole('alert')).toHaveTextContent('Sem conexão com o servidor');
    api.join.mockRejectedValueOnce(new ApiClientError(503, 'field_unavailable', null, 'Off.'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Entrar' })));
    expect(screen.getByRole('alert')).toHaveTextContent('ainda não recebe operações');
  });

  it('cria a operação: o comando entra e vê o código dele, com o link e o WhatsApp', async () => {
    const { api, props, view } = renderPanel(null);
    fireEvent.change(screen.getByLabelText('Nome da operação'), { target: { value: 'Serra do Rio Preto' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Criar operação' })));
    expect(api.create).toHaveBeenCalledWith('Serra do Rio Preto');
    expect(props.onSession).toHaveBeenCalledWith(command);
    view.rerender(<OperationPanel {...props} session={command} />);
    const invite = await screen.findByRole('region', { name: 'Código de Comando' });
    expect(invite).toHaveTextContent('RPT7 K4XQ');
    expect(invite).toHaveTextContent('https://firesync.test/#entrar=RPT7K4XQ');
    expect(screen.getByRole('link', { name: /whatsapp/i }).getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\?text=.*RPT7%20K4XQ/);
  });

  it('o comando adiciona uma equipe e recebe o código dela uma vez', async () => {
    const { api } = renderPanel(command);
    expect(await screen.findByText('Equipe 3')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nome da equipe'), { target: { value: 'Brigada Alfa' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Adicionar equipe' })));
    expect(api.addTeam).toHaveBeenCalledWith(command, 'Brigada Alfa', 'crew');
    const invite = screen.getByRole('region', { name: 'Código de Brigada Alfa' });
    expect(invite).toHaveTextContent('ABCD EFGH');
    expect(invite).toHaveTextContent('só aparece agora');
    expect(api.teams).toHaveBeenCalledTimes(2); // a lista se atualiza com a equipe nova
  });

  it('o comando troca o código de uma equipe, depois de confirmar', async () => {
    const { api } = renderPanel(command);
    await screen.findByText('Equipe 3');
    fireEvent.click(screen.getByRole('button', { name: 'Trocar código de Equipe 3' }));
    expect(api.rotate).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar troca do código de Equipe 3' })));
    expect(api.rotate).toHaveBeenCalledWith(command, 'team-3');
    expect(screen.getByRole('region', { name: 'Código de Equipe 3' })).toHaveTextContent('NEWC ODE2');
  });

  it('a equipe vê em que operação está, sem as ferramentas do comando', () => {
    const crew: OpSession = { ...command, team: { id: 'team-3', name: 'Equipe 3', role: 'crew' }, token: 'tok-3' };
    const { api } = renderPanel(crew);
    expect(screen.getByText(/Você entrou como Equipe 3/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Nome da equipe')).toBeNull();
    expect(api.teams).not.toHaveBeenCalled();
  });

  it('sair da operação pede confirmação', () => {
    const { props } = renderPanel(command);
    fireEvent.click(screen.getByRole('button', { name: 'Sair da operação' }));
    expect(props.onSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar saída' }));
    expect(props.onSession).toHaveBeenCalledWith(null);
  });

  it('o aviso de saída forçada (código trocado ou operação encerrada) aparece fora da operação', () => {
    renderPanel(null, { notice: 'Você saiu da operação.' });
    expect(screen.getByRole('status')).toHaveTextContent('Você saiu da operação.');
  });

  it('o código da equipe vem também em QR, para a câmera do outro celular abrir o link', async () => {
    renderPanel(command);
    fireEvent.change(screen.getByLabelText('Nome da equipe'), { target: { value: 'Equipe 4' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Adicionar equipe' })));
    expect(screen.getByRole('img', { name: 'QR para entrar como Equipe 4' }).getAttribute('src')).toMatch(/^data:image\/svg\+xml,/);
  });
});

describe('sem sinal: fila e passagem por QR', () => {
  const crew: OpSession = { ...command, team: { id: 'team-3', name: 'Equipe 3', role: 'crew' }, token: 'tok-3' };

  it('diz quantos envios esperam sinal só quando o envio falhou', () => {
    const { view, props } = renderPanel(crew, { waiting: { count: 3, failed: true } });
    expect(screen.getByRole('status')).toHaveTextContent('3 envios esperando sinal');
    view.rerender(<OperationPanel {...props} waiting={{ count: 3, failed: false }} />);
    expect(screen.queryByText(/esperando sinal/)).toBeNull();
  });

  it('mostra os informes que esperam em QR, duas linhas por QR, com a página', () => {
    renderPanel(crew, { lines: [LINE, LINE.replace('s1', 's2'), LINE.replace('s1', 's3')] });
    fireEvent.click(screen.getByRole('button', { name: 'Passar por QR' }));
    expect(screen.getByRole('img', { name: 'QR 1 de 2 dos informes' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Próximo QR' }));
    expect(screen.getByRole('img', { name: 'QR 2 de 2 dos informes' })).toBeInTheDocument();
  });

  it('sem informe esperando, não há QR para mostrar', () => {
    renderPanel(crew);
    expect(screen.getByRole('button', { name: 'Passar por QR' })).toBeDisabled();
  });

  it('a linha colada (SMS, rádio) entra na fila; o resto fica de fora, avisado', () => {
    const { props } = renderPanel(crew);
    fireEvent.change(screen.getByLabelText('Informe recebido por mensagem'), { target: { value: `${LINE}\noi, tudo bem?` } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(props.onRelay).toHaveBeenCalledWith([LINE]);
    expect(screen.getByText(/1 informe adicionado/)).toHaveTextContent('1 linha não era um informe do firesync e ficou de fora.');
  });

  it('sem câmera (ou sem permissão), pede para colar a linha', async () => {
    renderPanel(crew);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Ler QR de outro celular' })));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para abrir a câmera');
  });
});

describe('relatório e encerramento no painel', () => {
  it('o comando vê o relatório; a equipe de combate não', () => {
    renderPanel(command);
    expect(screen.getByRole('heading', { name: 'Relatório' })).toBeInTheDocument();
    cleanup();
    renderPanel({ ...command, team: { id: 'team-3', name: 'Equipe 3', role: 'crew' } });
    expect(screen.queryByRole('heading', { name: 'Relatório' })).toBeNull();
  });

  it('encerrada, a operação mostra só o relatório e a saída', () => {
    renderPanel({ ...command, closed: '2026-12-10T19:00:00Z' });
    expect(screen.getByRole('heading', { name: 'Relatório' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Equipes' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Sem sinal' })).toBeNull();
    expect(screen.getByRole('button', { name: /Sair da operação/ })).toBeInTheDocument();
  });
});
