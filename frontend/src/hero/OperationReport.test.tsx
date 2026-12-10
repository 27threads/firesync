import { act, fireEvent, render, screen } from '@testing-library/react';
import { ApiClientError } from '../api/client';
import { OperationReport } from './OperationReport';
import type { OpSession } from './operation';

const command: OpSession = {
  operation: { id: 'op-1', name: 'Serra do Rio Preto' },
  team: { id: 'team-c', name: 'Comando', role: 'command' },
  token: 'tok-c',
};

function renderReport(session: OpSession = command, emailOn = true) {
  const api = {
    report: vi.fn(async (_s: OpSession, kind: 'pdf' | 'csv') => ({ blob: new Blob([kind]), filename: `firesync-operacao-2026-12-10.${kind}` })),
    email: vi.fn(async (_s: OpSession, to: string[]) => ({ sent: to.length })),
  };
  const props = { session, api, emailOn, onEnd: vi.fn(async () => undefined), download: vi.fn() };
  render(<OperationReport {...props} />);
  return { api, props };
}

describe('relatório da operação', () => {
  it('baixa o PDF e o CSV com o nome que a API deu', async () => {
    const { api, props } = renderReport();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Baixar PDF' })));
    expect(api.report).toHaveBeenCalledWith(command, 'pdf');
    expect(props.download).toHaveBeenCalledWith(expect.any(Blob), 'firesync-operacao-2026-12-10.pdf');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Baixar CSV' })));
    expect(props.download).toHaveBeenLastCalledWith(expect.any(Blob), 'firesync-operacao-2026-12-10.csv');
  });

  it('manda por e-mail para os endereços digitados, sem guardá-los', async () => {
    const { api } = renderReport();
    fireEvent.change(screen.getByLabelText('Mandar por e-mail'), { target: { value: ' a@b.org, c@d.org;e@f.org ' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Enviar' })));
    expect(api.email).toHaveBeenCalledWith(command, ['a@b.org', 'c@d.org', 'e@f.org']);
    expect(screen.getByRole('status')).toHaveTextContent('Relatório enviado para 3 endereços.');
    expect(screen.getByLabelText('Mandar por e-mail')).toHaveValue('');
  });

  it('diz o que fazer quando o e-mail não vai', async () => {
    const { api } = renderReport();
    api.email.mockRejectedValueOnce(new ApiClientError(429, 'too_many_emails', null, 'x'));
    fireEvent.change(screen.getByLabelText('Mandar por e-mail'), { target: { value: 'a@b.org' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Enviar' })));
    expect(screen.getByRole('alert')).toHaveTextContent('já mandou 20 e-mails hoje');
    api.email.mockRejectedValueOnce(new ApiClientError(502, 'email_failed', null, 'x'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Enviar' })));
    expect(screen.getByRole('alert')).toHaveTextContent('O e-mail não foi. Tente de novo ou baixe o relatório.');
  });

  it('sem e-mail no servidor, só o download aparece', () => {
    renderReport(command, false);
    expect(screen.queryByLabelText('Mandar por e-mail')).toBeNull();
    expect(screen.getByRole('button', { name: 'Baixar PDF' })).toBeInTheDocument();
  });

  it('encerrar pede confirmação e explica o que acontece', async () => {
    const { props } = renderReport();
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar operação' }));
    expect(screen.getByText(/As equipes saem da operação/)).toHaveTextContent('90 dias');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar encerramento' })));
    expect(props.onEnd).toHaveBeenCalled();
  });

  it('com envios esperando sinal, avisa e não encerra', async () => {
    const { props } = renderReport();
    props.onEnd.mockRejectedValueOnce(new ApiClientError(0, 'queue_waiting', null, ''));
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar operação' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar encerramento' })));
    expect(screen.getByRole('alert')).toHaveTextContent('esperando sinal');
  });

  it('a operação encerrada mostra quando encerrou e até quando o relatório fica', () => {
    renderReport({ ...command, closed: '2026-12-10T19:00:00Z' });
    expect(screen.queryByRole('button', { name: 'Encerrar operação' })).toBeNull();
    expect(screen.getByText(/Operação encerrada em \d{2}\/\d{2}\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/O relatório fica para baixar até \d{2}\/03\/2027/)).toBeInTheDocument();
  });
});
