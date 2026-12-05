import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AnswerText, AssistantBubble, SUGGESTED_QUESTIONS, describeSource } from './AssistantBubble';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const SOURCE = { endpoint: 'POST /api/v1/calendar', region: 'Pantanal', start: '2020-01', end: '2020-12', data_version: '2026-11-14T19:48:30Z' };
const ACTION = { type: 'show_calendar', area: { type: 'region', region_id: 6 }, start: '2020-01', end: '2020-12' };

afterEach(() => vi.unstubAllGlobals());

test('a suggested question sends plain text and the action applies the calendar', async () => {
  const fetchMock = vi.fn(async () =>
    json({ answer: 'September 2020 was the worst month.', actions: [ACTION], notes: [], sources: [SOURCE], verified: true }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const onShowCalendar = vi.fn();
  render(<AssistantBubble onShowCalendar={onShowCalendar} />);

  fireEvent.click(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' }));
  fireEvent.click(screen.getByRole('button', { name: SUGGESTED_QUESTIONS[0] }));

  expect(await screen.findByText('September 2020 was the worst month.')).toBeInTheDocument();
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toMatch(/\/api\/v1\/ask$/);
  expect(JSON.parse(String(init.body))).toEqual({ messages: [{ role: 'user', content: SUGGESTED_QUESTIONS[0] }] });

  expect(screen.getByRole('list', { name: 'Fontes' })).toHaveTextContent(
    'NASA FIRMS via firesync calendário · Pantanal · 2020-01 a 2020-12 · versão dos dados 2026-11-14T19:48:30Z',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Ver no calendário' }));
  expect(onShowCalendar).toHaveBeenCalledWith(ACTION);
});

test('a long earlier answer goes back as history cut to the API limit', async () => {
  const fetchMock = vi.fn(async () => json({ answer: 'x'.repeat(5000), actions: [], notes: [], sources: [], verified: true }));
  vi.stubGlobal('fetch', fetchMock);
  render(<AssistantBubble onShowCalendar={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' }));
  fireEvent.click(screen.getByRole('button', { name: SUGGESTED_QUESTIONS[4] }));
  await screen.findByText('x'.repeat(5000));
  fireEvent.change(screen.getByLabelText('Sua pergunta'), { target: { value: 'And 2023?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  const body = JSON.parse(String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body));
  expect(body.messages.map((m: { content: string }) => m.content.length)).toEqual([SUGGESTED_QUESTIONS[4].length, 4000, 9]);
});

test('the audit download says it is preparing and blocks a second click until it ends', async () => {
  const download = { type: 'download_export', area: { type: 'region', region_id: 6 }, start: '2020-01', end: '2020-12' };
  let finishZip: (response: Response) => void = () => {};
  const fetchMock = vi.fn(async (url: string) =>
    url.endsWith('/ask')
      ? json({ answer: 'Here is the report.', actions: [download], notes: [], sources: [], verified: true })
      : new Promise<Response>((resolve) => {
          finishZip = resolve;
        }),
  );
  vi.stubGlobal('fetch', fetchMock);
  render(<AssistantBubble onShowCalendar={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' }));
  fireEvent.click(screen.getByRole('button', { name: SUGGESTED_QUESTIONS[4] }));

  fireEvent.click(await screen.findByRole('button', { name: 'Baixar pacote de auditoria' }));
  const preparing = await screen.findByRole('button', { name: 'Preparando o pacote de auditoria…' });
  expect(preparing).toBeDisabled();
  fireEvent.click(preparing);
  expect(fetchMock).toHaveBeenCalledTimes(2);

  finishZip(new Response('{}', { status: 500 }));
  expect(await screen.findByRole('button', { name: 'Baixar pacote de auditoria' })).toBeEnabled();
});

test('fire map sources name the time window', () => {
  expect(describeSource({ endpoint: 'GET /api/v1/detections/recent', hours: 72, data_version: 'v1' })).toBe(
    'NASA FIRMS via firesync mapa do fogo, últimas 72 h · versão dos dados v1',
  );
});

test('unavailable assistant tells the user to use the map', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json({ error: { code: 'assistant_unavailable', message: 'Daily limit reached, use the map.' } }, 503)));
  render(<AssistantBubble onShowCalendar={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' }));
  fireEvent.click(screen.getByRole('button', { name: SUGGESTED_QUESTIONS[3] }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Daily limit reached, use the map.');
});

test('escape closes the panel and focus returns to the bubble', () => {
  render(<AssistantBubble onShowCalendar={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' }));
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' })).toHaveFocus();
});

test('tab stays inside the open panel', () => {
  render(<AssistantBubble onShowCalendar={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' }));
  const close = screen.getByRole('button', { name: 'Fechar o assistente' });
  const input = screen.getByLabelText('Sua pergunta');
  fireEvent.change(input, { target: { value: 'hi' } });
  const send = screen.getByRole('button', { name: 'Enviar' });
  send.focus();
  fireEvent.keyDown(send, { key: 'Tab' });
  expect(close).toHaveFocus();
  fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
  expect(send).toHaveFocus();
});

test('answer markdown becomes paragraphs, bullets and bold without raw HTML', () => {
  const { container } = render(
    <AnswerText text={'Yes, **above** normal.\n\n- Peak: **September**\n- Low: February\n<img src=x onerror=alert(1)>'} />,
  );
  expect(container.querySelectorAll('li')).toHaveLength(2);
  expect(container.querySelector('li strong')).toHaveTextContent('September');
  expect(container.querySelector('p strong')).toHaveTextContent('above');
  expect(container.querySelector('img')).toBeNull();
});

test('hideBubble esconde o botão flutuante, e o painel aberto continua na tela', () => {
  const { rerender } = render(<AssistantBubble onShowCalendar={vi.fn()} hideBubble />);
  expect(screen.queryByRole('button', { name: 'Pergunte sobre os dados de fogo' })).not.toBeInTheDocument();

  rerender(<AssistantBubble onShowCalendar={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' }));
  rerender(<AssistantBubble onShowCalendar={vi.fn()} hideBubble />);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

test('buttons name the region and period when one answer covers several', async () => {
  const actions = [6, 3].map((id) => ({
    type: 'show_calendar',
    label: `${id === 6 ? 'Pantanal' : 'Cerrado'} · 2024-01 to 2024-12`,
    area: { type: 'region', region_id: id },
    start: '2024-01',
    end: '2024-12',
  }));
  vi.stubGlobal('fetch', vi.fn(async () => json({ answer: 'Both.', actions, notes: [], sources: [], verified: true })));
  render(<AssistantBubble onShowCalendar={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' }));
  fireEvent.click(screen.getByRole('button', { name: SUGGESTED_QUESTIONS[1] }));
  expect(await screen.findByRole('button', { name: 'Ver no calendário · Pantanal · 2024-01 to 2024-12' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Ver no calendário · Cerrado · 2024-01 to 2024-12' })).toBeInTheDocument();
});

test('a failed question goes back to the box and Try again sends it again', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(json({ error: { code: 'assistant_unavailable', message: 'Assistant unavailable, use the map.' } }, 503))
    .mockResolvedValueOnce(json({ answer: 'Second try worked.', actions: [], notes: [], sources: [], verified: true }));
  vi.stubGlobal('fetch', fetchMock);
  render(<AssistantBubble onShowCalendar={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' }));
  fireEvent.change(screen.getByLabelText('Sua pergunta'), { target: { value: 'E em 2023?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Assistant unavailable');
  expect(screen.getByLabelText('Sua pergunta')).toHaveValue('E em 2023?');
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  expect(await screen.findByText('Second try worked.')).toBeInTheDocument();
  const body = JSON.parse(String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body));
  expect(body.messages).toEqual([{ role: 'user', content: 'E em 2023?' }]);
});

test('the question box asks what the person wants to monitor', () => {
  render(<AssistantBubble onShowCalendar={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Pergunte sobre os dados de fogo' }));
  expect(screen.getByLabelText('Sua pergunta')).toHaveAttribute('placeholder', 'O que você quer acompanhar?');
});
