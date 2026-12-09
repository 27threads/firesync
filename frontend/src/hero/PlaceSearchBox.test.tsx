import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import PlaceSearchBox from './PlaceSearchBox';

const INDEX = {
  places: [
    ['Altamira', 'm', 'PA', -55.0, -9.0, -51.5, -3.0],
    ['Floresta Nacional de Altamira', 'u', 'PA', -55.8, -7.6, -55.0, -6.5],
  ],
};

afterEach(() => vi.unstubAllGlobals());

describe('caixa de busca de local', () => {
  it('baixa o índice ao tocar, lista os lugares e leva o mapa ao escolhido', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(INDEX) });
    vi.stubGlobal('fetch', fetchMock);
    const onPick = vi.fn();
    render(<PlaceSearchBox onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: /buscar local/i });
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'altam' } });
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Altamira, PA', 'Unidade de conservação · Floresta Nacional de Altamira (PA)']);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Floresta Nacional de Altamira' }));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('places-index.json'))).toHaveLength(1);
  });

  it('acha também estados, regiões e os biomas da API, antes dos municípios', async () => {
    const biomes = [{ region_id: 3, name: 'Cerrado', source: 'IBGE', bbox: [-60, -24, -41, -2] }];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve(String(url).includes('/regions') ? biomes : INDEX),
          text: () => Promise.resolve(JSON.stringify(String(url).includes('/regions') ? biomes : INDEX)),
        }),
      ),
    );
    const onPick = vi.fn();
    render(<PlaceSearchBox onPick={onPick} />);
    const box = screen.getByRole('combobox', { name: /buscar local/i });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'cerr' } });
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Bioma · Cerrado']);
    fireEvent.change(box, { target: { value: 'pa' } });
    expect((await screen.findAllByRole('option'))[0]).toHaveTextContent('Estado · Pará (PA)');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ kind: 'state', area: { type: 'outline', file: 'states', key: 'PA' } }));
  });

  it('diz quando não acha nada e quando o índice não carrega', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(INDEX) }));
    const { unmount } = render(<PlaceSearchBox onPick={vi.fn()} />);
    let box = screen.getByRole('combobox');
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(await screen.findByText('Nenhum lugar com esse nome.')).toBeInTheDocument();
    unmount();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    render(<PlaceSearchBox onPick={vi.fn()} />);
    box = screen.getByRole('combobox');
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'altamira' } });
    expect(await screen.findByText(/a busca não carregou/i)).toBeInTheDocument();
  });
});
