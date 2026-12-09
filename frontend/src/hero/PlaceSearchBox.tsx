// Caixa de busca unificada no mapa: digita o nome, escolhe na lista e o mapa vai até lá. Regiões e estados já vêm no
// site; o índice (~5 mil municípios e as áreas protegidas) e os biomas da API só são baixados quando a pessoa toca na
// caixa.
import { useId, useMemo, useState } from 'react';
import { fetchRegions } from '../api/client';
import type { RegionOption } from '../api/types';
import { Icon } from '../ui/Icon';
import { areaPlaces } from './areaPlaces';
import { parseIndex, placeLabel, searchPlaces, type PlaceEntry } from './placeSearch';

export const PLACES_URL = `${import.meta.env.BASE_URL}places-index.json`;

interface Props {
  onPick: (place: PlaceEntry) => void;
}

export default function PlaceSearchBox({ onPick }: Props) {
  const listId = useId();
  const [index, setIndex] = useState<PlaceEntry[] | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [biomes, setBiomes] = useState<RegionOption[]>([]);
  const areas = useMemo(() => areaPlaces(biomes), [biomes]);

  const load = () => {
    if (index || status === 'loading') return;
    setStatus('loading');
    // Sem a API, a busca segue sem os biomas.
    fetchRegions()
      .then((list) => Array.isArray(list) && setBiomes(list))
      .catch(() => undefined);
    fetch(PLACES_URL)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(
        (raw) => {
          setIndex(parseIndex(raw));
          setStatus('idle');
        },
        () => setStatus('error'),
      );
  };

  const results = useMemo(() => searchPlaces(index ? [...areas, ...index] : areas, query), [areas, index, query]);
  const typed = query.trim().length >= 2;
  const showList = open && typed;

  const pick = (place: PlaceEntry) => {
    onPick(place);
    setQuery(placeLabel(place));
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (results.length) setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const place = results[active];
      if (showList && place) pick(place);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  let message = '';
  if (status === 'loading') message = 'Carregando os nomes…';
  else if (status === 'error') message = 'A busca não carregou. Toque na caixa para tentar de novo.';
  else if (index && results.length === 0) message = 'Nenhum lugar com esse nome.';

  return (
    <div className="hm-search" role="search">
      <Icon name="search" size={16} />
      <input
        type="search"
        role="combobox"
        aria-label="Buscar local: estado, região, bioma, município, unidade de conservação ou terra indígena"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && results[active] ? `${listId}-${active}` : undefined}
        placeholder="Buscar estado, bioma, município, UC ou TI"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onFocus={() => {
          if (status === 'error') setStatus('idle');
          load();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {showList && (
        <div className="hm-popover hm-search__pop">
          {message && (
            <p className="hm-search__msg" role="status">
              {message}
            </p>
          )}
          <ul id={listId} role="listbox" aria-label="Lugares encontrados">
            {results.map((place, i) => (
              <li
                key={`${place.kind}-${place.name}-${place.state}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className="hm-search__opt"
                // mousedown, não click: o blur da caixa fecha a lista antes do click chegar
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(place);
                }}
                onMouseEnter={() => setActive(i)}
              >
                {placeLabel(place)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
