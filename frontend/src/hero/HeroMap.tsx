import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayerGroup, Map as LeafletMap, TileLayer } from 'leaflet';
import { fetchRecentDetections } from '../api/client';
import type { GeoJsonPolygon, PriorityCell, RecentDetectionsHexagonsResponse, RecentDetectionsResponse, RecentPointFeature } from '../api/types';
import { loadLeafletWithGeoman } from '../controls/leafletLoader';
import { SURFACE_VIEW } from './globeTransition';
import { loadRoads, paintRoadNames, paintRoads, ROAD_NAMES_MIN_ZOOM, ROAD_OPACITY, ROADS_MIN_ZOOM, sourceTile } from './roads';
import { BASEMAP, basemapUrlAt } from './basemap';
import {
  COUNT_GRADIENT,
  DEFAULT_FILTERS,
  HEX_FILL_OPACITY,
  hexQueryZoom,
  TIERS,
  TIER_COLOR,
  TIER_LABEL,
  type HeroFilters,
  type HeroMode,
  agoLabel,
  latestPass,
  announceArea,
  brasiliaLabel,
  frpColor,
  effectiveMw,
  hexFireColor,
  isSaturated,
  powerColor,
  SOLO_LABEL,
  STRENGTH_BANDS,
  bandGradient,
  bandWidth,
  soloStrength,
  filterCount,
  groupByTier,
  hexSummary,
  hexVisible,
  priorityVisible,
  staleness,
  tierStartsOpen,
  type MapSummary,
} from './heroMapModel';
import { areaLink, parseAreaLink, placeName, protectedAreas } from './mapLink';
import { fetchAccess, type Access } from './access';
import { cardHtml } from './fireCardHtml';
import { outlineOf, outlineUrl } from './areaPlaces';
import { browserStorage, loadView, saveView, type StartChoice } from './startView';
import { loadRole, meMarkerHtml, ROLE_LABEL, saveRole, toMyPosition, type MyPosition, type Role } from './myLocation';
import { HINT_MS, wheelGate } from './wheelGesture';
import { OperationPanel } from './OperationPanel';
import { pendingLines } from './compact';
import type { ReportFields } from './reportFields';
import { canEdit, operationApi, queuePoint, queueRelay, queueReport } from './operation';
import { PinCard } from './PinCard';
import { useJoinCode, useOperation } from './useOperation';
import { PIN_DROP_SIZE, PIN_LABEL, addUpdate, loadPins, pinMarkerHtml, pinName, savePins, type Pin, type PinKind, type PinStatus } from './pins';
import { buildFireCard, fromMeLine, frontGoes, type CellContext, type FireCardInput, type FrontSummary } from './fireCard';
import { groupFronts, type FireFront, type FirePixel } from './fireFronts';
import { loadHeights, paintSlope, SLOPE_COLOR, terrainAt, tileCenterLat, type PointTerrain } from './terrain';
import { fetchOutlook } from './forecast';
import { arrowShape, fetchWeather, interpolateWind, windGrid, type Weather } from './weather';
import { STATE_BORDER_STYLE, STATES_URL, stateLabels, stateLabelsVisible, type StatesCollection } from './stateBorders';
import { Icon } from '../ui/Icon';
import PlaceSearchBox from './PlaceSearchBox';
import type { PlaceEntry } from './placeSearch';
import { triageFromFronts, triageFromHexagons, triageSummary, type FrontInput, type TriageItem } from './triage';
import './heroMap.css';

interface Props {
  /** O mapa só reage a toque e roda quando a descida do globo terminou. */
  active: boolean;
  /** Descer para o explorador. */
  onNext: () => void;
  /** O que a pessoa escolheu na abertura da primeira visita: ir até ela, a um lugar ou ver o Brasil. */
  start?: StartChoice | null;
  /** Afastar além do Brasil (roda, pinça ou o botão "Afastar"): volta ao globo visto de longe. */
  onLeaveToGlobe?: () => void;
  /** O globo da abertura está por cima do mapa (o aviso da roda espera ele sair). */
  covered?: boolean;
}

/** Guardado depois que a pessoa usa a roda no mapa: o aviso de como usar a roda não volta. */
const ZOOM_HINT_KEY = 'firesync.dicazoom';

interface View {
  bbox: [number, number, number, number];
  zoom: number;
}

const PAGE = 10;
/** A partir deste zoom, na aba Fogo agora, cada detecção vira o seu pixel real de 375 m do VIIRS. */
export const PIXEL_ZOOM = 7;
/** Raio da área estimada em volta de cada pixel (m): funde vizinhos a 375 m e 530 m (diagonal), não toca frentes a 600 m. */
const AREA_RADIUS_M = 280;
/** Meio lado do pixel nominal do VIIRS (375 m) em graus de latitude. */
const HALF_PIXEL_LAT = 187.5 / 111_320;
/** A inclinação só aparece de perto: de longe as imagens de relevo são grossas e achatam os morros. */
const SLOPE_MIN_ZOOM = 10;
type MapLayerId = 'wind' | 'roads' | 'slope';
/** Zoom of a shared link: the whole resolution 4 cell (about 42 km across) and its neighbours. */
const LINK_ZOOM = 8;
const fmt = (n: number) => new Intl.NumberFormat('pt-BR').format(n);
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Popup text for a click on the map. Every value is escaped before it becomes HTML. */
const popupHtml = ({ title, lines }: MapSummary) =>
  `<div class="hm-pop"><strong>${escape(title)}</strong>${lines.map((line) => `<span>${escape(line)}</span>`).join('')}</div>`;
/** Card de um foco, em seções na ordem de quem combate. */
/** A célula H3 que contém um ponto (teste de ponto no polígono). */
function cellAt(cells: RecentDetectionsHexagonsResponse | null, lat: number, lon: number): CellContext | null {
  if (!cells) return null;
  const shares = Object.fromEntries((cells.alerts?.risk?.tiers ?? []).map((x) => [x.tier, x.historical_share]));
  for (const f of cells.features) {
    const ring = f.geometry.coordinates[0] ?? [];
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i] as [number, number];
      const [xj, yj] = ring[j] as [number, number];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) {
      const p = f.properties;
      return { alertLevel: p.alert_level, riskTier: p.risk_tier, riskShare: p.risk_tier ? shares[p.risk_tier] ?? null : null };
    }
  }
  return null;
}

export default function HeroMap({ active, onNext, start, onLeaveToGlobe, covered = false }: Props) {
  const leaveToGlobe = useRef(onLeaveToGlobe);
  leaveToGlobe.current = onLeaveToGlobe;
  const mapNode = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<typeof import('leaflet') | null>(null);
  const hexLayer = useRef<LayerGroup | null>(null);
  const tileLayer = useRef<TileLayer | null>(null);
  const backdropLayer = useRef<TileLayer | null>(null);
  const shapeLayer = useRef<LayerGroup | null>(null);
  const windLayer = useRef<LayerGroup | null>(null);
  const meLayer = useRef<LayerGroup | null>(null);
  const pinLayer = useRef<LayerGroup | null>(null);
  // Pontos marcados à mão: o pino que acabou de ser arrastado até o mapa (ainda sem tipo), o ponto salvo com o cartão
  // aberto e o pino que está sendo arrastado do botão (a posição na tela).
  const [pins, setPins] = useState<Pin[]>(() => loadPins(window.localStorage));
  const [pinDraft, setPinDraft] = useState<{ lat: number; lon: number } | null>(null);
  const [pinOpen, setPinOpen] = useState<string | null>(null);
  // Operação compartilhada (RFC 0005): os pontos de quem está nela vão para o servidor e voltam para as outras equipes.
  const operation = useOperation(setPins);
  const opSession = operation.session;
  // O que espera sinal: no selo do botão Operação só quando o último envio falhou (enviando agora não conta).
  const opWaiting = operation.waiting.failed ? operation.waiting.count : 0;
  const opLabel = opSession ? `Operação ${opSession.operation.name}` + (opWaiting ? `, ${opWaiting} esperando sinal` : '') : 'Operação: dividir os pontos com as equipes';
  const [opPanel, setOpPanel] = useState(false);
  const [joinCode, forgetJoinCode] = useJoinCode();
  const [pinDrag, setPinDrag] = useState<{ x: number; y: number } | null>(null);
  const pinDragStart = useRef<{ x: number; y: number } | null>(null);
  const pinDropped = useRef(false);
  // Onde a pessoa está (GPS do aparelho), como centro de comando ou equipe em campo. Fica só neste aparelho.
  const [role, setRole] = useState<Role | null>(() => loadRole(window.localStorage));
  const [locating, setLocating] = useState(false);
  const [me, setMe] = useState<MyPosition | null>(null);
  const [meError, setMeError] = useState('');
  const [mePanel, setMePanel] = useState(false);
  const meRef = useRef<MyPosition | null>(null);
  const meCentered = useRef(false);
  const roadsLayer = useRef<TileLayer | null>(null);
  const slopeLayer = useRef<import('leaflet').GridLayer | null>(null);
  const [ready, setReady] = useState(false);
  // Camadas para quem combate: vento ligado de início; estradas e inclinação quando a pessoa pede.
  // O mapa abre limpo: o vento e a legenda ficam à mão, mas desligados (pedido do Weberson em 09/12/2026).
  const [layers, setLayers] = useState<Record<MapLayerId, boolean>>({ wind: false, roads: false, slope: false });
  const [windInfo, setWindInfo] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  // Vento mais fraco e mais forte entre as leituras da vista, para a legenda.
  const [windRange, setWindRange] = useState<[number, number] | null>(null);
  // Células H3 da vista quando o mapa mostra os pixels: dão o "comparado ao usual" e o risco do card.
  const [cells, setCells] = useState<RecentDetectionsHexagonsResponse | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [zoomTick, setZoomTick] = useState(0);

  // A shared link (`?at=lat,lon&view=risk`) opens the map on that area, in that view, with the list open.
  const [link] = useState(() => parseAreaLink(window.location.search));
  // Sem link, o mapa abre onde a pessoa parou na última visita.
  const [savedView] = useState(() => (link ? null : loadView(browserStorage())));
  const [mode, setMode] = useState<HeroMode>(link?.mode ?? 'fire');
  // Clear view first: it is the image the globe lands on. "Latest image" shows the real last full day (smoke, clouds).
  const [filters, setFilters] = useState<HeroFilters>(DEFAULT_FILTERS);
  // Legenda e filtros num card só: aberto na tela grande, recolhido no celular.
  const [keyOpen, setKeyOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(link !== null);
  const [shown, setShown] = useState(PAGE);
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({});
  const [groupShown, setGroupShown] = useState<Record<string, number>>({});

  const [data, setData] = useState<RecentDetectionsResponse | null>(null);
  const pixels = data?.mode === 'points';
  const power = pixels || (data?.mode === 'hexagons' && data.features.some((f) => typeof f.properties.frp_sum === 'number'));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [clock, setClock] = useState(() => Date.now());

  const [areaPanel, setAreaPanel] = useState<'none' | 'more' | 'draw' | 'coords'>('none');
  const [drawing, setDrawing] = useState('');
  const [hasShape, setHasShape] = useState(false);
  const [coords, setCoords] = useState({ lat: '-3.1', lon: '-60.2', radius: '50' });
  // Name of the area just sent to the calendar below, for the "See its calendar" hint.
  const [announced, setAnnounced] = useState('');
  // Cell whose link was just copied, or whose link has to be shown because the clipboard is not available.
  const [shared, setShared] = useState<{ id: string; url: string; copied: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLElement>(null);

  // The footer grows to two or three lines (Risk tab, narrow screens): the controls above it follow its height.
  // On the phone the toolbar wraps: the panels below it follow too.
  useEffect(() => {
    const foot = footRef.current;
    const root = rootRef.current;
    const toolbar = root?.querySelector<HTMLElement>('.hm-toolbar');
    if (!foot || !root || !toolbar || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      root.style.setProperty('--hm-foot', `${foot.offsetHeight}px`);
      root.style.setProperty('--hm-top', `${toolbar.offsetTop + toolbar.offsetHeight}px`);
    });
    [foot, toolbar].forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  // Relógio do "Data updated X h ago".
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Cria o mapa uma vez, no enquadramento em que a descida do globo termina.
  useEffect(() => {
    let cancelled = false;
    let map: LeafletMap | null = null;
    void loadLeafletWithGeoman().then((L) => {
      const node = mapNode.current;
      if (cancelled || !node) return;
      leafletRef.current = L;
      map = L.map(node, { zoomControl: false, scrollWheelZoom: false, fadeAnimation: false, zoomSnap: 0, minZoom: SURFACE_VIEW.zoom, preferCanvas: true }).setView(
        link ? [link.lat, link.lon] : savedView ? [savedView.lat, savedView.lon] : [SURFACE_VIEW.latitude, SURFACE_VIEW.longitude],
        link ? LINK_ZOOM : savedView ? Math.max(savedView.zoom, SURFACE_VIEW.zoom) : SURFACE_VIEW.zoom,
        { animate: false },
      );
      hexLayer.current = L.layerGroup().addTo(map);
      shapeLayer.current = L.layerGroup().addTo(map);
      // Áreas estimadas dos incêndios: desenhadas opacas e com a transparência no painel, para a união não ter emendas.
      const areas = map.createPane('hm-fire-areas');
      areas.style.zIndex = '405';
      areas.style.opacity = '0.72';
      const windPane = map.createPane('hm-wind');
      windPane.style.zIndex = '460';
      windPane.style.pointerEvents = 'none';
      windLayer.current = L.layerGroup().addTo(map);
      meLayer.current = L.layerGroup().addTo(map);
      pinLayer.current = L.layerGroup().addTo(map);
      // State borders above the hexagons (thin line, no fill, no clicks), loaded after the map opens.
      const borders = map.createPane('hm-borders');
      borders.style.zIndex = '450';
      borders.style.pointerEvents = 'none';
      // O contorno do estado ou da região escolhidos na busca, acima da divisa branca, que tem a mesma linha.
      const chosen = map.createPane('hm-chosen');
      chosen.style.zIndex = '455';
      chosen.style.pointerEvents = 'none';
      const labels = L.layerGroup();
      const syncLabels = () => {
        if (!map) return;
        if (stateLabelsVisible(map.getZoom())) labels.addTo(map);
        else labels.remove();
      };
      map.on('zoomend', syncLabels);
      fetch(STATES_URL)
        .then((response) => (response.ok ? (response.json() as Promise<StatesCollection>) : null))
        .then((states) => {
          if (!states || cancelled || !map) return;
          const renderer = L.canvas({ pane: 'hm-borders' });
          L.geoJSON(states as unknown as GeoJSON.FeatureCollection, {
            pane: 'hm-borders',
            interactive: false,
            style: () => ({ ...STATE_BORDER_STYLE, renderer }),
          }).addTo(map);
          for (const { state, latlng } of stateLabels(states)) {
            L.marker(latlng, {
              pane: 'hm-borders',
              icon: L.divIcon({ className: 'hm-state-label', html: escape(state), iconSize: [28, 16], iconAnchor: [14, 8] }),
              interactive: false,
              keyboard: false,
            }).addTo(labels);
          }
          syncLabels();
        })
        .catch(() => undefined); // without the borders the map works as before
      const publish = () => {
        if (!map) return;
        const b = map.getBounds();
        setView({ bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom: map.getZoom() });
        const center = map.getCenter();
        saveView(browserStorage(), { lat: center.lat, lon: center.lng, zoom: map.getZoom() });
      };
      let settle = 0;
      map.on('moveend', publish);
      map.on('zoomend', () => {
        window.clearTimeout(settle);
        settle = window.setTimeout(() => setZoomTick((t) => t + 1), 140);
      });
      map.on('pm:create', (event) => {
        const layer = (event as unknown as { layer: import('leaflet').Layer }).layer;
        shapeLayer.current?.clearLayers();
        shapeLayer.current?.addLayer(layer);
        setHasShape(true);
        setDrawing('');
        const geometry = (layer as unknown as { toGeoJSON: () => { geometry: GeoJsonPolygon } }).toGeoJSON().geometry;
        if (geometry.type === 'Polygon') {
          announceArea({ type: 'geojson', geometry });
          setAnnounced('A área desenhada');
        }
      });
      mapRef.current = map;
      publish();
      setReady(true);
    });
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
  }, [link]);

  // Imagem de fundo: a vista limpa, posta quando o mapa abre.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    // Uma camada só; na vista limpa, o tile de perto vem do Sentinel-2 e o de longe do Blue Marble.
    const base = BASEMAP;
    const Layer = L.TileLayer.extend({
      getTileUrl(coords: { x: number; y: number; z: number }) {
        return L.Util.template(basemapUrlAt(base, coords.z), { x: coords.x, y: coords.y, z: coords.z });
      },
    }) as unknown as new (url: string, o: import('leaflet').TileLayerOptions) => TileLayer;
    const layer = new Layer(base.url, {
      attribution: base.attribution,
      maxNativeZoom: base.near.maxNativeZoom,
      maxZoom: 19,
      keepBuffer: 4,
    }).addTo(map);
    layer.bringToBack();
    // De perto, o Sentinel-2 demora (~2 s por tile no EOX): por baixo dele fica o Blue Marble ampliado, que já está
    // em cache, para o mapa nunca ficar vazio enquanto a imagem nítida chega.
    const backdrop = L.tileLayer(base.url, { minZoom: base.near.fromZoom, maxZoom: 19, maxNativeZoom: base.maxNativeZoom, keepBuffer: 4 }).addTo(map);
    backdrop.bringToBack();
    tileLayer.current?.remove();
    backdropLayer.current?.remove();
    tileLayer.current = layer;
    backdropLayer.current = backdrop;
  }, [ready]);

  // Ao ficar ativo (e ao carregar), o mapa mede de novo o espaço que ocupa.
  useEffect(() => {
    if (active) mapRef.current?.invalidateSize({ animate: false });
  }, [active, ready]);

  // Como usar a roda, por poucos segundos a cada vez que o mapa aparece, até a pessoa usar a roda no mapa uma vez.
  const [zoomHint, setZoomHint] = useState(false);
  const [touch] = useState(() => window.matchMedia?.('(pointer: coarse)').matches ?? false);
  useEffect(() => {
    if (!ready || covered || window.localStorage.getItem(ZOOM_HINT_KEY)) return;
    setZoomHint(true);
    const off = window.setTimeout(() => setZoomHint(false), HINT_MS);
    return () => window.clearTimeout(off);
  }, [ready, covered]);

  // Roda do mouse, como no Google Maps: rolar para cima aproxima e para baixo afasta, sem rolar a página.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !active || !map) return;
    const el = map.getContainer();
    let target = map.getZoom();
    let anchor = map.getSize().divideBy(2);
    let raf = 0;
    // Já no Brasil inteiro, continuar afastando sobe ao globo. Um toque leve do trackpad não basta: soma os giros.
    let pushOut = 0;
    const step = () => {
      raf = 0;
      const z = map.getZoom();
      const diff = target - z;
      if (Math.abs(diff) < 0.01) {
        map.setZoomAround(anchor, target, { animate: false });
        return;
      }
      map.setZoomAround(anchor, z + diff * 0.28, { animate: false });
      raf = requestAnimationFrame(step);
    };
    // The wheel over the map only zooms, never scrolls the page (review on 15/11: zooming out sent people back up).
    // The page menu and the "See the fire season in this area" button are the ways out.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // O resto de um giro que acabou de passar entre globo e mapa (a inércia do trackpad) não age.
      if (wheelGate.pass() === 'held') return;
      const unit = e.deltaMode === 1 ? 33 : 120;
      if (!raf && e.deltaY > 0 && map.getZoom() <= SURFACE_VIEW.zoom + 0.01) {
        pushOut += e.deltaY / unit;
        if (pushOut >= 1.5) {
          pushOut = 0;
          wheelGate.hold();
          leaveToGlobe.current?.();
        }
        return;
      }
      pushOut = 0;
      if (!raf) target = map.getZoom();
      const before = target;
      target = Math.max(SURFACE_VIEW.zoom, Math.min(map.getMaxZoom(), target - Math.max(-1, Math.min(1, e.deltaY / unit)) * 0.6));
      // Afastando, chegou ao Brasil inteiro: o resto deste giro para aqui. Subir ao globo pede um giro novo.
      if (e.deltaY > 0 && before > SURFACE_VIEW.zoom + 0.01 && target <= SURFACE_VIEW.zoom + 0.01) wheelGate.hold();
      anchor = map.mouseEventToContainerPoint(e);
      if (!raf) raf = requestAnimationFrame(step);
      if (target !== before) {
        window.localStorage.setItem(ZOOM_HINT_KEY, '1');
        setZoomHint(false);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    // Na pinça o Leaflet deixa passar um pouco do zoom mínimo antes de voltar: passou, sobe ao globo.
    let pinchedOut = false;
    const onZoom = () => {
      const below = map.getZoom() < SURFACE_VIEW.zoom - 0.25;
      if (below && !pinchedOut) leaveToGlobe.current?.();
      pinchedOut = below;
    };
    map.on('zoom', onZoom);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      el.removeEventListener('wheel', onWheel);
      map.off('zoom', onZoom);
    };
  }, [ready, active]);

  // Busca os dados da área visível. Os dados anteriores ficam na tela enquanto os novos chegam.
  // O primeiro pedido sai sem espera assim que o mapa existe, ainda na descida do globo, para os focos
  // já estarem no mapa quando ele aparece; os seguintes esperam o mapa parar de mexer.
  const firstFetch = useRef(true);
  useEffect(() => {
    if (!view) return;
    const delay = firstFetch.current ? 0 : 400;
    firstFetch.current = false;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      // De longe, hexágonos (resolução 4). De perto, na aba Fogo agora, cada detecção com o seu pixel real de 375 m;
      // as células vêm junto, só para o card dizer se a área está acima do usual e qual é o risco.
      const pixels = mode === 'fire' && view.zoom >= PIXEL_ZOOM;
      const hexes = fetchRecentDetections({ bbox: view.bbox, zoom: hexQueryZoom(view.zoom), hours: 24, mode: 'hexagons' }, controller.signal);
      const request = pixels
        ? Promise.all([fetchRecentDetections({ bbox: view.bbox, zoom: view.zoom, hours: 24, mode: 'points' }, controller.signal), hexes.catch(() => null)])
        : hexes.then((h) => [h, null] as const);
      request
        .then(([response, hexCells]) => {
          if (controller.signal.aborted) return;
          setData(response);
          setCells(response.mode === 'hexagons' ? response : hexCells && hexCells.mode === 'hexagons' ? hexCells : null);
        })
        .catch((e: unknown) => {
          if (controller.signal.aborted) return;
          setError(e instanceof Error ? e.message : 'Os focos recentes estão indisponíveis.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [view, reload, mode]);

  const alerts = data?.alerts;
  // Contorno das áreas de risco sem fogo agora (aviso antecipado): h3-js só carrega quando a camada de risco abre.
  const [h3, setH3] = useState<typeof import('h3-js') | null>(null);
  useEffect(() => {
    if (mode === 'risk' && !h3) void import('h3-js').then(setH3);
  }, [mode, h3]);
  const priorities = useMemo(
    () => (alerts?.priority ?? []).filter((cell) => priorityVisible(cell, mode, filters)),
    [alerts, mode, filters],
  );
  // Fila de triagem: de longe, as células com fogo; de perto, cada grupo de pixels vizinhos.
  const triage = useMemo<TriageItem[]>(() => {
    if (!data || mode !== 'fire') return [];
    if (data.mode === 'hexagons') return triageFromHexagons(data.features, data.alerts?.priority ?? [], filters.intensities);
    const shownPoints = data.features.filter((f) => filters.intensities.includes(f.properties.intensity));
    const fronts = groupFronts(
      shownPoints.map((f) => ({
        lat: f.geometry.coordinates[1],
        lon: f.geometry.coordinates[0],
        frp: typeof f.properties.frp === 'number' ? f.properties.frp : 0,
        saturated: isSaturated(f.properties),
        time: Date.parse(f.properties.acquired_utc),
        satellite: f.properties.satellite,
      })),
    );
    const inputs: FrontInput[] = fronts.map((front) => {
      const lead = shownPoints[front.lead]!;
      const members = front.members.map((i) => shownPoints[i]!.properties);
      return {
        id: `o-${lead.geometry.coordinates[0].toFixed(4)}-${lead.geometry.coordinates[1].toFixed(4)}`,
        lat: lead.geometry.coordinates[1],
        lon: lead.geometry.coordinates[0],
        mw: members.reduce((sum, p) => sum + effectiveMw(p), 0),
        pixels: members.length,
        strong: members.filter((p) => p.intensity === 'high').length,
        lengthKm: front.lengthKm,
        goesActive: frontGoes(members.map((p) => p.goes))?.status === 'active',
      };
    });
    return triageFromFronts(inputs);
  }, [data, mode, filters.intensities]);
  const triageCount = triageSummary(triage);
  // De perto, cada pixel tem a hora da passagem: o comandante vê há quanto tempo o satélite olhou para a vista.
  const lastPass = useMemo(() => (data?.mode === 'points' ? latestPass(data.features.map((f) => f.properties.acquired_utc)) : null), [data]);
  useEffect(() => {
    setShown(PAGE);
    setGroupShown({});
  }, [mode, filters, view]);

  // Desenha os hexágonos (ou os pontos, com o zoom muito perto) e os ícones de alerta.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = hexLayer.current;
    if (!L || !map || !layer) return;
    layer.clearLayers();
    if (!data) return;
    const near = map.getZoom() >= 6;
    // The popup pans clear of the toolbar and the status on top of the map (on the phone they hid it); at most half the map.
    const root = rootRef.current;
    const topControls = root ? [...root.querySelectorAll<HTMLElement>('.hm-toolbar, .hm-right')].map((el) => el.offsetTop + el.offsetHeight) : [];
    const topPad = Math.min(Math.max(0, ...topControls) + 8, map.getSize().y / 2);
    // Embaixo fica o botão "Ver o calendário": o popup também fica acima dele.
    const bottomControls = root ? [...root.querySelectorAll<HTMLElement>('.hm-next')].map((el) => root.offsetHeight - el.offsetTop) : [];
    const bottomPad = Math.min(Math.max(0, ...bottomControls) + 8, map.getSize().y / 3);
    const popup = (maxWidth: number) => ({
      className: 'hm-popup',
      maxWidth,
      autoPanPaddingTopLeft: [12, topPad] as [number, number],
      autoPanPaddingBottomRight: [12, bottomPad] as [number, number],
    });
    // O popup fica no mapa, não na camada: o auto-pan move o mapa, chegam dados novos e o redesenho não o fecha.
    const openAt = (latlng: import('leaflet').LatLngExpression, html: string, maxWidth: number) =>
      L.popup(popup(maxWidth)).setLatLng(latlng).setContent(html).openOn(map);
    if (data.mode === 'points') {
      // Ocorrências: pixels vizinhos viram um fogo só. Cada uma é uma área estimada arredondada que segue os pixels (não
      // um contorno convexo). O "acima do usual" não aparece no mapa (decisão de 09/12/2026): fica no card, como contexto.
      const shown = data.features.filter((f) => filters.intensities.includes(f.properties.intensity));
      const withPower = shown.every((f) => typeof f.properties.frp === 'number');
      const pixels: FirePixel[] = shown.map((f) => ({
        lat: f.geometry.coordinates[1],
        lon: f.geometry.coordinates[0],
        frp: typeof f.properties.frp === 'number' ? f.properties.frp : 0,
        saturated: isSaturated(f.properties),
        time: Date.parse(f.properties.acquired_utc),
        satellite: f.properties.satellite,
      }));
      const fronts = groupFronts(pixels);
      const openPixel = (f: RecentPointFeature, front?: FrontSummary) => {
        const [lng, lat] = f.geometry.coordinates;
        const cell = cellAt(cells, lat, lng);
        const card = openAt([lat, lng], cardHtml(buildFireCard({ point: f.properties, lat, lon: lng, cell, front, me: meRef.current })), 340);
        void enrichCard(card, f, cell, front);
      };
      const summaryOf = (front: FireFront): FrontSummary | undefined =>
        front.members.length < 2
          ? undefined
          : {
              pixels: front.members.length,
              frpSum: withPower ? front.frpSum : null,
              saturated: front.saturated,
              lengthKm: front.lengthKm,
              earliestUtc: front.earliest < front.latest ? new Date(front.earliest).toISOString() : undefined,
              satellites: front.satellites,
              goes: frontGoes(front.members.map((i) => shown[i]!.properties.goes)),
            };
      // A área é a união de círculos de AREA_RADIUS_M em volta de cada pixel: vizinhos (375 m) se fundem, e frentes
      // separadas (mais de 600 m) nunca se tocam. Desenhada em duas passadas num painel opaco (borda, depois o miolo)
      // e com a transparência no painel inteiro, a união não mostra emendas.
      const zoom = map.getZoom();
      const metresPerPx = (lat: number) => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** (zoom + 8);
      const plans = fronts.map((front) => {
        const pts = front.hull.map((ll) => map.latLngToContainerPoint(ll));
        const span = Math.max(Math.max(...pts.map((q) => q.x)) - Math.min(...pts.map((q) => q.x)), Math.max(...pts.map((q) => q.y)) - Math.min(...pts.map((q) => q.y)));
        const power = front.members.reduce((s, i) => s + effectiveMw(shown[i]!.properties), 0);
        const lead = shown[front.lead]!;
        const summary = summaryOf(front);
        return { front, span, color: powerColor(power), lead, summary, open: () => openPixel(lead, summary) };
      });
      const areaRenderer = L.canvas({ pane: 'hm-fire-areas', padding: 0.3 });
      for (const pass of ['edge', 'fill'] as const) {
        for (const { front, span, color, open } of plans) {
          if (span < 14) continue;
          for (const i of front.members) {
            const [lng, lat] = shown[i]!.geometry.coordinates;
            const edge = pass === 'edge' ? 2.5 * metresPerPx(lat) : 0;
            L.circle([lat, lng], {
              renderer: areaRenderer,
              radius: AREA_RADIUS_M + edge,
              stroke: false,
              fillColor: pass === 'edge' ? '#ffffff' : color,
              fillOpacity: 1,
            })
              .on('click', open)
              .addTo(layer);
          }
        }
      }
      for (const { front, span, color, lead, open } of plans) {
        if (span >= 14) continue;
        // De longe a frente cabe em poucos pixels de tela: um marcador, maior para frente que para foco solto.
        const [lng, lat] = lead.geometry.coordinates;
        const k = lead.properties.intensity;
        const radius = front.members.length > 1 ? 9 : k === 'high' ? 7 : k === 'medium' ? 6 : 5;
        L.circleMarker([lat, lng], { radius, color: '#ffffff', weight: 2.5, fillColor: color, fillOpacity: 0.95 }).on('click', open).addTo(layer);
      }
      // De bem perto, os pixels de 375 m por cima da área, cada um com a própria potência e o próprio card.
      for (const f of shown) {
        const [lng, lat] = f.geometry.coordinates;
        const dLng = HALF_PIXEL_LAT / Math.cos((lat * Math.PI) / 180);
        const bounds: [[number, number], [number, number]] = [
          [lat - HALF_PIXEL_LAT, lng - dLng],
          [lat + HALF_PIXEL_LAT, lng + dLng],
        ];
        const a = map.latLngToContainerPoint(bounds[0]);
        const b = map.latLngToContainerPoint(bounds[1]);
        if (Math.abs(b.x - a.x) < 12) continue;
        L.rectangle(bounds, { color: '#ffffff', weight: 1, fillColor: frpColor(f.properties), fillOpacity: 0.85 })
          .on('click', () => openPixel(f))
          .addTo(layer);
      }
      return;
    }
    const shares = Object.fromEntries((data.alerts?.risk?.tiers ?? []).map((t) => [t.tier, t.historical_share]));
    // Aviso antecipado: áreas de risco alto ou muito alto sem fogo nos últimos 7 dias não têm hexágono de foco, então
    // vêm da lista da API e são desenhadas por inteiro, com contorno tracejado (sem fogo agora). Os focos ficam por cima.
    if (mode === 'risk' && h3) {
      for (const cell of priorities) {
        if (!cell.risk_tier || (cell.detections_7d ?? 0) > 0) continue;
        const latlngs = h3.cellToBoundary(cell.h3) as [number, number][];
        const [lng, lat] = cell.center;
        const fill = TIER_COLOR[cell.risk_tier];
        const props = { h3: cell.h3, detections: 0, n_low: 0, n_medium: 0, n_high: 0, alert_level: cell.alert_level, risk_prob: cell.risk_prob, risk_tier: cell.risk_tier };
        L.polygon(latlngs, { color: fill, weight: 2, dashArray: '6 4', fillColor: fill, fillOpacity: HEX_FILL_OPACITY * 0.6 })
          .on('click', (e: import('leaflet').LeafletMouseEvent) => openAt(e.latlng, popupHtml(hexSummary(props, lat!, lng!, data.hours, shares, filters.intensities)), 300))
          .addTo(layer);
      }
    }
    for (const f of data.features) {
      const p = f.properties;
      if (!hexVisible(p, mode, filters)) continue;
      const ring = f.geometry.coordinates[0] ?? [];
      if (ring.length < 3) continue;
      const risk = mode === 'risk' && p.risk_tier;
      const fill = risk ? TIER_COLOR[p.risk_tier!] : hexFireColor(p, filters.intensities);
      const fire = p.detections > 0;
      const latlngs = ring.map(([lng, lat]) => [lat!, lng!] as [number, number]);
      const centreLat = ring.reduce((sum, c) => sum + (c[1] ?? 0), 0) / ring.length;
      const centreLng = ring.reduce((sum, c) => sum + (c[0] ?? 0), 0) / ring.length;
      // Far away the cells are tiny: an outline in their own colour makes them bigger and keeps the colour readable.
      // Close up a white outline separates neighbours on the dark satellite image.
      L.polygon(latlngs, {
        color: near ? '#ffffff' : fill,
        fillColor: fill,
        weight: risk && fire && near ? 2.5 : near ? 1.2 : 2.5,
        fillOpacity: HEX_FILL_OPACITY,
      })
        .on('click', (e: import('leaflet').LeafletMouseEvent) => openAt(e.latlng, popupHtml(hexSummary(p, centreLat, centreLng, data.hours, shares, filters.intensities)), 300))
        .addTo(layer);
    }
  }, [data, cells, mode, filters, zoomTick, ready, h3, priorities]);

  // Card de um pixel: abre na hora com o que o satélite diz e completa com vento, relevo e acesso quando chegam.
  const enrichCard = useCallback(async (card: import('leaflet').Popup, f: RecentPointFeature, cell: CellContext | null, front?: FrontSummary) => {
    const [lng, lat] = f.geometry.coordinates;
    const input: FireCardInput = { point: f.properties, lat, lon: lng, cell, front, me: meRef.current, weather: 'loading', outlook: 'loading', terrain: 'loading', access: 'loading' };
    const render = () => card.setContent(cardHtml(buildFireCard(input)));
    render();
    const settle = <T,>(job: Promise<T>, key: 'terrain' | 'access') =>
      job
        .then((value) => {
          (input as unknown as Record<string, unknown>)[key] = value;
        })
        .catch(() => {
          (input as unknown as Record<string, unknown>)[key] = 'error';
        })
        .finally(render);
    await Promise.all([
      // O vento de agora e a previsão vêm da mesma chamada.
      fetchOutlook(lat, lng)
        .then((o) => {
          input.weather = o.now;
          input.outlook = o;
        })
        .catch(() => {
          input.weather = 'error';
          input.outlook = 'error';
        })
        .finally(render),
      settle<PointTerrain>(terrainAt(lat, lng), 'terrain'),
      settle<Access>(fetchAccess(lat, lng), 'access'),
    ]);
  }, []);

  // Setas de vento sobre a vista: uma grade de pontos do Open-Meteo, refeita quando o mapa para de andar.
  const windCache = useRef(new Map<string, Weather>());
  useEffect(() => {
    const L = leafletRef.current;
    const group = windLayer.current;
    if (!L || !group) return;
    // As setas antigas ficam até as novas chegarem; só somem quando a camada é desligada. Como os focos, as
    // setas são pedidas já na descida do globo.
    if (!layers.wind || !view) {
      group.clearLayers();
      setWindRange(null);
      setWindInfo('idle');
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const grid = windGrid(view.bbox);
      const missing = grid.filter(([la, lo]) => !windCache.current.has(`${la},${lo}`));
      setWindInfo('loading');
      (missing.length ? fetchWeather(missing, controller.signal) : Promise.resolve([] as Weather[]))
        .then((list) => {
          list.forEach((w, i) => {
            const [la, lo] = missing[i]!;
            windCache.current.set(`${la},${lo}`, w);
          });
          if (controller.signal.aborted) return;
          group.clearLayers();
          const map = mapRef.current;
          const samples = grid.map(([la, lo]) => windCache.current.get(`${la},${lo}`)).filter((w): w is Weather => Boolean(w));
          if (!map || samples.length === 0) throw new Error('sem vento');
          // Campo de vento: uma seta fina a cada 48 px da tela, interpolada das leituras, com o comprimento pela
          // velocidade. Todas as setas viram duas linhas no canvas (contorno escuro e traço claro), meio transparentes.
          const STEP = 48;
          const size = map.getSize();
          const parts: import('leaflet').LatLngExpression[][] = [];
          for (let y = STEP / 2; y < size.y; y += STEP) {
            for (let x = STEP / 2 + ((y / STEP) % 2 ? STEP / 2 : 0); x < size.x; x += STEP) {
              const at = map.containerPointToLatLng([x, y]);
              const wind = interpolateWind(samples, at.lat, at.lng);
              if (!wind) continue;
              for (const line of arrowShape(x, y, wind)) parts.push(line.map((pt) => map.containerPointToLatLng(pt)));
            }
          }
          const renderer = L.canvas({ pane: 'hm-wind', padding: 0.2 });
          const base = { renderer, interactive: false, lineCap: 'round' as const, lineJoin: 'round' as const };
          L.polyline(parts, { ...base, color: '#0b0d10', weight: 3.2, opacity: 0.22 }).addTo(group);
          L.polyline(parts, { ...base, color: '#ffffff', weight: 1.4, opacity: 0.62 }).addTo(group);
          const speeds = samples.map((w) => w.windKmh);
          setWindRange([Math.min(...speeds), Math.max(...speeds)]);
          setWindInfo('ok');
        })
        .catch(() => {
          if (!controller.signal.aborted) setWindInfo('error');
        });
    }, 700);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [layers.wind, view, ready]);

  // Estradas, rios e nomes do OpenStreetMap por cima da imagem de satélite, meio transparentes.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    if (!layers.roads) {
      roadsLayer.current?.remove();
      roadsLayer.current = null;
      return;
    }
    // Em multiplicação com a imagem: o fundo claro do OSM some, e ficam as estradas, os rios e os nomes por cima do
    // satélite. Com transparência simples, o fundo bege do OSM cobria a imagem e o mapa parecia outro.
    const layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      className: 'hm-roads',
      opacity: 0.9,
      maxZoom: 19,
      maxNativeZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" rel="noopener">colaboradores do OpenStreetMap</a>',
    }).addTo(map);
    roadsLayer.current = layer;
    // Por cima, as estradas em amarelo (tiles vetoriais do OSM): no raster elas ficavam apagadas demais.
    if (!map.getPane('hm-roads-vec')) map.createPane('hm-roads-vec').style.zIndex = '390';
    const RoadLayer = L.GridLayer.extend({
      createTile(coords: { x: number; y: number; z: number }, done: (error: Error | null, tile: HTMLElement) => void) {
        const tile = document.createElement('canvas');
        tile.width = 256;
        tile.height = 256;
        const s = sourceTile(coords.z, coords.x, coords.y);
        loadRoads(s.z, s.x, s.y)
          .then(({ roads }) => {
            const ctx = tile.getContext('2d');
            if (ctx) paintRoads(ctx, roads, s, coords.z);
            done(null, tile);
          })
          .catch((e: Error) => done(e, tile));
        return tile;
      },
    });
    const vector = new (RoadLayer as unknown as new (o: import('leaflet').GridLayerOptions) => import('leaflet').GridLayer)({
      pane: 'hm-roads-vec',
      minZoom: ROADS_MIN_ZOOM,
      maxZoom: 19,
      opacity: ROAD_OPACITY,
    }).addTo(map);
    // Os nomes vão na camada do topo, opacos: acima das áreas de fogo e dos pontos, abaixo só dos cards.
    if (!map.getPane('hm-road-names')) {
      const pane = map.createPane('hm-road-names');
      pane.style.zIndex = '650';
      pane.style.pointerEvents = 'none';
    }
    const NameLayer = L.GridLayer.extend({
      createTile(coords: { x: number; y: number; z: number }, done: (error: Error | null, tile: HTMLElement) => void) {
        const tile = document.createElement('canvas');
        tile.width = 256;
        tile.height = 256;
        const s = sourceTile(coords.z, coords.x, coords.y);
        loadRoads(s.z, s.x, s.y)
          .then(({ names }) => {
            const ctx = tile.getContext('2d');
            if (ctx) paintRoadNames(ctx, names, s);
            done(null, tile);
          })
          .catch((e: Error) => done(e, tile));
        return tile;
      },
    });
    const names = new (NameLayer as unknown as new (o: import('leaflet').GridLayerOptions) => import('leaflet').GridLayer)({
      pane: 'hm-road-names',
      minZoom: ROAD_NAMES_MIN_ZOOM,
      maxZoom: 19,
    }).addTo(map);
    return () => {
      names.remove();
      vector.remove();
      layer.remove();
    };
  }, [layers.roads, ready]);

  // Inclinação do terreno (SRTM da NASA), calculada no navegador a partir das imagens de relevo.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    if (!layers.slope) return;
    const SlopeLayer = L.GridLayer.extend({
      createTile(coords: { x: number; y: number; z: number }, done: (error: Error | null, tile: HTMLElement) => void) {
        const tile = document.createElement('canvas');
        tile.width = 256;
        tile.height = 256;
        loadHeights(coords.z, coords.x, coords.y)
          .then((heights) => {
            const ctx = tile.getContext('2d');
            if (ctx) ctx.putImageData(new ImageData(paintSlope(heights, tileCenterLat(coords.y, coords.z), coords.z), 256, 256), 0, 0);
            done(null, tile);
          })
          .catch((e: Error) => done(e, tile));
        return tile;
      },
    });
    const layer = new (SlopeLayer as unknown as new (o: import('leaflet').GridLayerOptions) => import('leaflet').GridLayer)({ minZoom: SLOPE_MIN_ZOOM, maxNativeZoom: 12, maxZoom: 19, opacity: 1, zIndex: 3 });
    layer.addTo(map);
    slopeLayer.current = layer;
    return () => {
      layer.remove();
      slopeLayer.current = null;
    };
  }, [layers.slope, ready]);

  const focusCell = useCallback((cell: PriorityCell) => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([cell.center[1], cell.center[0]], Math.max(map.getZoom(), 8), { animate: false });
  }, []);

  const share = (id: string, center: [number, number]) => {
    const url = areaLink(window.location.href, center, mode);
    const copy = navigator.clipboard?.writeText(url) ?? Promise.reject(new Error('no clipboard'));
    copy.then(
      () => setShared({ id, url, copied: true }),
      () => setShared({ id, url, copied: false }),
    );
  };

  // Lugar escolhido na busca: o mapa enquadra o município ou a área protegida inteira, sem passar do zoom de perto.
  // Região, estado ou bioma escolhidos na busca também viram a área do painel "Temporada nesta área". O estado e a
  // região aparecem contornados no mapa, como uma área desenhada.
  const goToPlace = useCallback((place: PlaceEntry) => {
    mapRef.current?.fitBounds(place.bounds, { maxZoom: 11, animate: false });
    const area = place.area;
    if (!area) return;
    const name = place.kind === 'region' ? `Região ${place.name}` : place.name;
    if (area.type === 'region') {
      shapeLayer.current?.clearLayers();
      setHasShape(false);
      announceArea(area);
      setAnnounced(name);
      return;
    }
    fetch(outlineUrl(area))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((collection) => {
        const geometry = outlineOf(collection, area);
        const L = leafletRef.current;
        if (!geometry || !L) return;
        shapeLayer.current?.clearLayers();
        const outline = L.geoJSON(geometry, {
          style: { color: '#2f4fd6', weight: 3, opacity: 0.95, fillOpacity: 0.08 },
          interactive: false,
          pane: 'hm-chosen',
          renderer: L.canvas({ pane: 'hm-chosen' }),
        } as import('leaflet').GeoJSONOptions);
        shapeLayer.current?.addLayer(outline);
        setHasShape(true);
        announceArea({ type: 'geojson', geometry, name });
        setAnnounced(name);
      })
      .catch(() => undefined); // sem o contorno, o mapa só vai até o lugar
  }, []);

  // De perto, a ocorrência tem os pixels: o mapa chega mais perto que de longe, onde a ocorrência é uma célula.
  const focusItem = useCallback((item: TriageItem) => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([item.center[1], item.center[0]], Math.max(map.getZoom(), item.lengthKm === undefined ? 8 : 11), { animate: false });
  }, []);

  // GPS: o centro de comando pega a posição uma vez (é um posto fixo); a equipe em campo acompanha enquanto anda.
  useEffect(() => {
    if (!locating || !role) return;
    if (!('geolocation' in navigator)) {
      setMeError('Este navegador não dá a localização.');
      setMePanel(true);
      setLocating(false);
      return;
    }
    const ok = (p: GeolocationPosition) => {
      setMeError('');
      setMe(toMyPosition(p, role));
    };
    const fail = (e: GeolocationPositionError) => {
      setMePanel(true);
      setMeError(e.code === e.PERMISSION_DENIED ? 'Sem permissão para a localização. Libere nas configurações do navegador.' : 'Não foi possível achar sua posição agora.');
      if (e.code === e.PERMISSION_DENIED) setLocating(false);
    };
    const options = { enableHighAccuracy: true, maximumAge: 15_000, timeout: 20_000 };
    if (role === 'command') {
      navigator.geolocation.getCurrentPosition(ok, fail, options);
      return;
    }
    const id = navigator.geolocation.watchPosition(ok, fail, options);
    return () => navigator.geolocation.clearWatch(id);
  }, [locating, role]);

  // Desenha a posição: o posto de comando ou o ponto da equipe com o círculo de precisão do GPS.
  useEffect(() => {
    meRef.current = locating ? me : null;
    const L = leafletRef.current;
    const map = mapRef.current;
    const group = meLayer.current;
    if (!L || !map || !group) return;
    group.clearLayers();
    if (!locating || !me) return;
    if (me.role === 'field' && me.accuracyM > 15)
      L.circle([me.lat, me.lon], { radius: me.accuracyM, color: '#2563eb', weight: 1, fillColor: '#2563eb', fillOpacity: 0.12, interactive: false }).addTo(group);
    const size: [number, number] = me.role === 'command' ? [34, 34] : [22, 22];
    L.marker([me.lat, me.lon], {
      icon: L.divIcon({ className: 'hm-me-icon', html: meMarkerHtml(me.role, me.headingDeg), iconSize: size, iconAnchor: [size[0] / 2, size[1] / 2] }),
      keyboard: false,
      zIndexOffset: 1000,
      title: me.role === 'command' ? 'Centro de comando: você' : 'Equipe em campo: você',
    }).addTo(group);
    if (!meCentered.current) {
      meCentered.current = true;
      map.setView([me.lat, me.lon], Math.max(map.getZoom(), 10), { animate: false });
    }
  }, [me, locating, ready]);

  // O link de entrada (#entrar=CÓDIGO) abre o painel com o código no campo.
  useEffect(() => {
    if (joinCode) {
      closePinCard();
      setMePanel(false);
      setOpPanel(true);
    }
  }, [joinCode]); // só um código novo abre o painel
  // Saiu da operação sem pedir (código trocado, operação encerrada): o painel abre para dizer por quê.
  useEffect(() => {
    if (operation.notice) setOpPanel(true);
  }, [operation.notice]);

  // Desenha os pontos marcados e guarda a lista neste aparelho.
  useEffect(() => {
    savePins(window.localStorage, pins);
    const L = leafletRef.current;
    const group = pinLayer.current;
    if (!L || !group) return;
    group.clearLayers();
    // Os dois se arrastam para ajustar o lugar.
    for (const pin of pins)
      L.marker([pin.lat, pin.lon], {
        icon: L.divIcon({ className: 'hm-me-icon', html: pinMarkerHtml(pin), iconSize: PIN_DROP_SIZE, iconAnchor: [PIN_DROP_SIZE[0] / 2, PIN_DROP_SIZE[1] - 1] }),
        title: `${PIN_LABEL[pin.kind]}: ${pinName(pin)}`,
        draggable: canEdit(pin, opSession),
        zIndexOffset: 900,
      })
        .on('click', () => {
          setMePanel(false);
          setOpPanel(false);
          setPinDraft(null);
          setPinOpen(pin.id);
        })
        .on('dragend', (e: import('leaflet').LeafletEvent) => {
          const { lat, lng } = (e.target as import('leaflet').Marker).getLatLng();
          movePin(pin.id, lat, lng);
        })
        .addTo(group);
    if (pinDraft)
      L.marker([pinDraft.lat, pinDraft.lon], {
        icon: L.divIcon({ className: 'hm-me-icon', html: pinMarkerHtml(null), iconSize: PIN_DROP_SIZE, iconAnchor: [PIN_DROP_SIZE[0] / 2, PIN_DROP_SIZE[1] - 1] }),
        title: 'Pino novo: arraste para ajustar',
        draggable: true,
        zIndexOffset: 1100,
      })
        .on('dragend', (e: import('leaflet').LeafletEvent) => {
          const { lat, lng } = (e.target as import('leaflet').Marker).getLatLng();
          setPinDraft({ lat, lon: lng });
        })
        .addTo(group);
  }, [pins, pinDraft, ready, opSession]);

  const openPin = pins.find((pin) => pin.id === pinOpen) ?? null;
  // Ponto de uma operação: a mudança entra na fila e vai para o servidor (a posição e o nome mais novos ganham).
  const sharePin = (pin: Pin) => {
    if (pin.op) operation.queue((box) => queuePoint(box, pin, new Date().toISOString()));
  };
  const editPin = (id: string, change: (pin: Pin) => Pin) => {
    const pin = pins.find((item) => item.id === id);
    if (!pin) return;
    const next = change(pin);
    setPins((list) => list.map((item) => (item.id === id ? next : item)));
    sharePin(next);
  };
  const movePin = (id: string, lat: number, lon: number) => editPin(id, (pin) => ({ ...pin, lat, lon }));
  // A atualização de um ponto da operação leva um id (o mesmo no servidor) e a equipe deste celular.
  const updatePin = (pin: Pin, update: { status: PinStatus | null; text: string; fields?: ReportFields }) => {
    const next = addUpdate(pin, update, new Date().toISOString());
    if (pin.op && opSession) {
      const last = { ...next.updates!.at(-1)!, id: crypto.randomUUID(), team: opSession.team.name };
      next.updates = [...next.updates!.slice(0, -1), last];
      operation.queue((box) => queueReport(box, pin.id, last));
    }
    setPins((list) => list.map((item) => (item.id === pin.id ? next : item)));
  };
  // O pino solto no mapa (no ponto da tela) ou, num clique sem arrastar ou fora do mapa, no meio do que se vê.
  const dropPin = (screen: { x: number; y: number } | null) => {
    const map = mapRef.current;
    if (!map) return;
    const box = map.getContainer().getBoundingClientRect();
    const inside = screen && screen.x >= box.left && screen.x <= box.right && screen.y >= box.top && screen.y <= box.bottom;
    const at = inside ? map.containerPointToLatLng([screen.x - box.left, screen.y - box.top]) : map.getCenter();
    setMePanel(false);
    setOpPanel(false);
    setPinOpen(null);
    setPinDraft({ lat: at.lat, lon: at.lng });
  };
  const closePinCard = () => {
    setPinDraft(null);
    setPinOpen(null);
  };
  // Marcado o tipo, o cartão continua aberto no ponto novo, para dar o nome e a primeira atualização.
  const placePin = (kind: PinKind) => {
    if (!pinDraft) return;
    // Na operação, o id é um UUID criado aqui: o mesmo no servidor, por qualquer caminho que o ponto chegue.
    const id = opSession ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const pin: Pin = { id, lat: pinDraft.lat, lon: pinDraft.lon, kind };
    if (opSession) pin.op = { id: opSession.operation.id, teamId: opSession.team.id, team: opSession.team.name };
    setPins((list) => [...list, pin]);
    sharePin(pin);
    setPinDraft(null);
    setPinOpen(id);
  };

  const startLocating = (next: Role) => {
    saveRole(window.localStorage, next);
    setRole(next);
    setMe(null);
    setMeError('');
    meCentered.current = false;
    setLocating(true);
    setMePanel(false);
  };

  // A escolha da abertura: ir até a pessoa (pelo GPS, como equipe em campo se ela ainda não disse o papel), ao lugar
  // buscado ou ao Brasil inteiro.
  const started = useRef<StartChoice | null>(null);
  useEffect(() => {
    if (!start || !ready || started.current === start) return;
    started.current = start;
    if (start.kind === 'me') startLocating(role ?? 'field');
    else if (start.kind === 'place') goToPlace(start.place);
    else mapRef.current?.setView([SURFACE_VIEW.latitude, SURFACE_VIEW.longitude], SURFACE_VIEW.zoom, { animate: false });
  }, [start, ready]);

  const zoomBy = (direction: 1 | -1) => {
    const map = mapRef.current;
    if (!map) return;
    if (direction < 0 && map.getZoom() <= SURFACE_VIEW.zoom + 0.01) {
      leaveToGlobe.current?.();
      return;
    }
    map.setZoom(Math.max(SURFACE_VIEW.zoom, map.getZoom() + direction), { animate: false });
  };

  const startDraw = (shape: 'Rectangle' | 'Polygon') => {
    const map = mapRef.current;
    if (!map) return;
    map.pm.disableDraw();
    if (drawing === shape) {
      setDrawing('');
      return;
    }
    map.pm.enableDraw(shape, { snappable: false, tooltips: false });
    setDrawing(shape);
  };

  const clearShape = () => {
    mapRef.current?.pm.disableDraw();
    shapeLayer.current?.clearLayers();
    setHasShape(false);
    setDrawing('');
    setAnnounced('');
  };

  const placeCircle = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    const lat = Number(coords.lat);
    const lon = Number(coords.lon);
    const km = Number(coords.radius);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180 || !(km >= 1 && km <= 200)) return;
    shapeLayer.current?.clearLayers();
    const circle = L.circle([lat, lon], { radius: km * 1000, color: '#2f4fd6', weight: 2, fillOpacity: 0.12 });
    shapeLayer.current?.addLayer(circle);
    map.fitBounds(circle.getBounds(), { padding: [40, 40], maxZoom: 11, animate: false });
    setHasShape(true);
    setAreaPanel('none');
    announceArea({ type: 'point', lat, lon, radius_km: km });
    setAnnounced(`${km} km em volta de ${lat}, ${lon}`);
  };

  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  const count = filterCount(mode, filters);
  const solo = filters.intensities.length === 1 ? filters.intensities[0] : undefined;
  const risk = alerts?.risk;
  const fresh = data ? staleness(data.updated_at, clock) : null;

  const shareButtons = (id: string, center: [number, number], name: string) => (
    <>
      <button type="button" className="hm-share" onClick={() => share(id, center)} aria-label={`Copiar um link para ${name}`}>
        {shared?.id === id && shared.copied ? 'Link copiado' : 'Copiar link'}
      </button>
      {shared?.id === id && !shared.copied && (
        <input className="hm-sharelink" readOnly value={shared.url} aria-label={`Link para ${name}`} onFocus={(e) => e.currentTarget.select()} />
      )}
    </>
  );

  const card = (cell: PriorityCell) => {
    const name = placeName(cell.place, cell.center[1], cell.center[0]);
    return (
      <div key={cell.h3} className="hm-cardwrap">
        <button type="button" className="hm-card" onClick={() => focusCell(cell)}>
          <strong>{name}</strong>
          {protectedAreas(cell.place).map((area) => (
            <span key={area} className="hm-line hm-protected">
              {area}
            </span>
          ))}
          <span className="hm-line">
            Próximos 14 dias{' '}
            {cell.risk_tier ? (
              <b className="hm-chip" style={{ background: TIER_COLOR[cell.risk_tier], color: cell.risk_tier === 'medium' || cell.risk_tier === 'lower' ? '#222' : '#fff' }}>
                {TIER_LABEL[cell.risk_tier]}
              </b>
            ) : (
              'indisponível'
            )}
          </span>
          <span className="hm-line">
            Agora{' '}
            {cell.detections_7d == null ? 'indisponível' : cell.detections_7d > 0 ? `${fmt(cell.detections_7d)} focos em 7 dias` : 'Nenhum foco nos últimos 7 dias'}
          </span>
        </button>
        {shareButtons(cell.h3, cell.center, name)}
      </div>
    );
  };

  // Item da fila de triagem: o que o comandante pesa para mandar equipe (força, tamanho, o que está perto, se queima agora).
  const triageCard = (item: TriageItem) => {
    const name = placeName(item.place, item.center[1], item.center[0]);
    return (
      <div key={item.id} className="hm-cardwrap">
        <button type="button" className="hm-card" onClick={() => focusItem(item)}>
          <strong>{name}</strong>
          {protectedAreas(item.place).map((area) => (
            <span key={area} className="hm-line hm-protected">
              {area}
            </span>
          ))}
          <span className="hm-line">
            <b>{`${fmt(Math.round(item.mw))} MW`}</b>
            {` · ${fmt(item.pixels)} ${item.pixels === 1 ? 'pixel' : 'pixels'}`}
            {item.strong > 0 && ` · ${fmt(item.strong)} ${item.strong === 1 ? 'forte' : 'fortes'}`}
          </span>
          {item.lengthKm !== undefined && item.lengthKm >= 0.1 && <span className="hm-line">{`Extensão de ${item.lengthKm.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`}</span>}
          {item.goesActive && <span className="hm-tag hm-tag--live">GOES vê fogo agora</span>}
          {locating && me && <span className="hm-line hm-from-me">{fromMeLine(me, item.center[1], item.center[0])}</span>}
        </button>
        {shareButtons(item.id, item.center, name)}
      </div>
    );
  };

  return (
    <div ref={rootRef} className="hm" data-active={active ? 'true' : 'false'} aria-hidden={!active} {...(active ? {} : { inert: '' as unknown as boolean })}>
      <div ref={mapNode} className="hm__map" role="application" aria-label="Mapa do fogo" />

      <nav className="hm-toolbar" aria-label="Vista do mapa e área">
        <div className="hm-tabs" role="tablist" aria-label="Vista do mapa">
          {(
            [
              ['fire', 'Fogo agora'],
              ['risk', 'Risco nos próximos 14 dias'],
            ] as const
          ).map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={mode === value} onClick={() => setMode(value)}>
              {label}
            </button>
          ))}
        </div>
        <PlaceSearchBox onPick={goToPlace} />
        <button
          type="button"
          className="hm-tool"
          aria-expanded={areaPanel !== 'none'}
          aria-pressed={areaPanel !== 'none' || drawing !== ''}
          onClick={() => setAreaPanel(areaPanel === 'none' ? 'more' : 'none')}
        >
          <Icon name="ellipsis" size={16} />
          Mais opções
        </button>
        {areaPanel === 'more' && (
          <div className="hm-popover" role="group" aria-label="Mais opções de área">
            <button type="button" className="hm-row" onClick={() => setAreaPanel('draw')}>
              <Icon name="pen-line" size={16} />
              Desenhar área
            </button>
            <button type="button" className="hm-row" onClick={() => setAreaPanel('coords')}>
              <Icon name="map-pin" size={16} />
              Coordenadas
            </button>
          </div>
        )}
        {areaPanel === 'draw' && (
          <div className="hm-popover" role="group" aria-label="Desenhar uma área no mapa">
            <button type="button" className="hm-row" aria-pressed={drawing === 'Rectangle'} onClick={() => startDraw('Rectangle')}>
              Retângulo
            </button>
            <button type="button" className="hm-row" aria-pressed={drawing === 'Polygon'} onClick={() => startDraw('Polygon')}>
              Polígono
            </button>
            {hasShape && (
              <button type="button" className="hm-row" onClick={clearShape}>
                Limpar área
              </button>
            )}
          </div>
        )}
        {areaPanel === 'coords' && (
          <form className="hm-popover hm-coords" onSubmit={placeCircle}>
            <label>
              Latitude
              <input type="number" step="any" min={-90} max={90} required value={coords.lat} onChange={(e) => setCoords({ ...coords, lat: e.target.value })} />
            </label>
            <label>
              Longitude
              <input type="number" step="any" min={-180} max={180} required value={coords.lon} onChange={(e) => setCoords({ ...coords, lon: e.target.value })} />
            </label>
            <label>
              Raio (km, de 1 a 200)
              <input type="number" step="any" min={1} max={200} required value={coords.radius} onChange={(e) => setCoords({ ...coords, radius: e.target.value })} />
            </label>
            <button type="submit" className="hm-row hm-row--primary">
              Mostrar esta área
            </button>
          </form>
        )}
      </nav>

      {/* Legenda e filtros num card só: cada item da legenda que dá para esconder é também o filtro dele. */}
      <section className={`hm-key${keyOpen ? ' hm-key--open' : ''}`} aria-label="Legenda e filtros">
        <button type="button" className="hm-key__head" aria-expanded={keyOpen} onClick={() => setKeyOpen((v) => !v)}>
          <span>Legenda e filtros</span>
          {count > 0 && <span className="hm-count">{count}</span>}
          <Icon name="chevron-down" size={16} className={keyOpen ? 'hm-caret hm-caret--open' : 'hm-caret'} />
        </button>
        {!keyOpen && mode === 'fire' && solo && <p className="hm-key__note">{SOLO_LABEL[solo]}</p>}
        {keyOpen && mode === 'fire' && (
          <div className="hm-key__body">
            <div className="hm-key__sec">
              <h3>{pixels ? 'Potência do fogo, FRP (MW) · últimas 24 h' : power ? 'Potência do fogo por área, FRP (MW) · 24 h' : 'Focos por área · últimas 24 h'}</h3>
              {power ? (
                <>
                  {/* A barra de cor é o filtro: cada faixa é uma força de pixel; um toque mostra só ela. */}
                  <div className="hm-bands" role="group" aria-label="Mostrar só uma força de pixel">
                    {STRENGTH_BANDS.map((b) => (
                      <button
                        key={b.strength}
                        type="button"
                        className="hm-band"
                        style={{ flexBasis: `${(bandWidth(b) * 100).toFixed(1)}%` }}
                        aria-pressed={solo === b.strength}
                        data-dim={solo && solo !== b.strength ? 'true' : undefined}
                        onClick={() => setFilters({ ...filters, intensities: soloStrength(filters.intensities, b.strength) })}
                      >
                        <i style={{ background: bandGradient(b) }} />
                        <strong>{b.label}</strong>
                        <span>{b.range}</span>
                      </button>
                    ))}
                  </div>
                  <small className="hm-bands__hint">
                    {solo ? 'Toque de novo na faixa para ver todas as forças.' : 'Força de cada pixel: toque numa faixa para ver só ela.'}
                  </small>
                </>
              ) : (
                <>
                  <div className="hm-gradient" style={{ background: COUNT_GRADIENT }} />
                  <div className="hm-gradient-labels">
                    <span>1</span>
                    <span>10</span>
                    <span>100+</span>
                  </div>
                </>
              )}
            </div>

            {(layers.wind || layers.slope) && (
              <div className="hm-key__sec">
                <h3>Camadas ligadas</h3>
                {layers.wind && (
                  <p className="hm-sym">
                    <svg className="hm-wind-key" viewBox="0 0 40 16" aria-hidden="true">
                      <path d="M4 8h12M12 5l4 3-4 3" />
                      <path d="M20 8h17M33 4.5l4 3.5-4 3.5" />
                    </svg>
                    Vento agora: a seta mostra para onde o fogo é empurrado; mais comprida, mais forte
                    {windRange && ` (${Math.round(windRange[0])} a ${Math.round(windRange[1])} km/h na vista)`}
                  </p>
                )}
                {layers.slope && (
                  <p className="hm-sym">
                    {(['suave', 'forte', 'muito_forte'] as const).map((k) => (
                      <i key={k} className="hm-swatch" style={{ background: `rgba(${SLOPE_COLOR[k].slice(0, 3).join(',')},0.8)` }} />
                    ))}{' '}
                    Inclinação 10–20%, 20–35%, acima de 35%
                  </p>
                )}
              </div>
            )}

            <details className="hm-key__how">
              <summary>Como ler o mapa</summary>
              <small>
                {pixels
                  ? 'Cada área é uma ocorrência estimada: pixels vizinhos juntos. A cor da área é a potência somada da ocorrência; a de cada pixel, a dele. Pixel saturado conta como pelo menos 25 MW.'
                  : power
                    ? 'Quanto mais amarelo, mais potência de fogo somada na área (NOAA-20). A soma é só dos pixels da força à mostra, e muitos pixels fracos juntos também ficam amarelos. Aproxime para ver as ocorrências.'
                    : 'Quanto mais amarelo, mais focos na área.'}
              </small>
              <small>
                De perto, cada quadrado é um pixel de 375 m do VIIRS onde houve fogo em algum lugar dentro dele, na passagem mais
                recente dos satélites NOAA-20 e NOAA-21. Clique para ver a hora, a potência, o vento, o terreno e o acesso.
              </small>
            </details>
          </div>
        )}
        {keyOpen && mode === 'risk' && (
          <div className="hm-key__body">
            <div className="hm-key__sec" role="group" aria-label="Faixa de risco">
              <h3>Risco de fogo nos próximos 14 dias</h3>
              {TIERS.map((t) => {
                const share = risk?.tiers.find((x) => x.tier === t)?.historical_share;
                return (
                  <button key={t} type="button" className="hm-check" aria-pressed={filters.tiers.includes(t)} onClick={() => setFilters({ ...filters, tiers: toggle(filters.tiers, t) })}>
                    <i className="hm-swatch" style={{ background: TIER_COLOR[t] }} />
                    <span>
                      {TIER_LABEL[t]}
                      {share != null && <small>{`houve fogo em ${Math.round(share * 100)}% dos casos passados`}</small>}
                    </span>
                  </button>
                );
              })}
              <small>Toque numa faixa para esconder ou mostrar.</small>
            </div>
            <div className="hm-key__sec">
              <h3>Áreas</h3>
              <button type="button" className="hm-check hm-check--option" aria-pressed={filters.quietOnly} onClick={() => setFilters({ ...filters, quietOnly: !filters.quietOnly })}>
                <i className="hm-ring hm-ring--quiet" />
                <span>Só as sem focos agora</span>
              </button>
              <p className="hm-sym">
                <i className="hm-swatch hm-swatch--dashed" /> Contorno tracejado: risco alto sem fogo agora
              </p>
            </div>
          </div>
        )}
      </section>

      <div className="hm-right">
        <section className="hm-status" role="status" aria-label="Situação dos dados">
          <strong>
            {mode === 'risk'
              ? risk
                ? `Risco calculado em ${brasiliaLabel(risk.scored_at)} (Brasília)`
                : 'Risco indisponível nesta vista'
              : lastPass
                ? `Satélite passou ${agoLabel(lastPass, clock)}`
                : data
                ? `Dados atualizados ${agoLabel(data.updated_at, clock)}`
                : loading
                  ? 'Carregando os focos recentes…'
                  : 'Hora da atualização indisponível'}
          </strong>
          <span>{mode === 'risk' ? 'Olha 14 dias à frente' : lastPass ? `${brasiliaLabel(lastPass)} (Brasília), o pixel mais recente na vista` : 'O que o satélite viu nas últimas 24 horas'}</span>
          <span>{mode === 'risk' ? 'Baseado em quantas vezes houve fogo depois, no passado. Não é garantia.' : lastPass ? 'Toque num pixel para ver a hora dele' : 'Aproxime para ver a hora de cada passagem'}</span>
          {error && (
            <span className="hm-alert">
              A API não respondeu.{' '}
              <button type="button" className="hm-link" onClick={() => setReload((v) => v + 1)}>
                Tentar de novo
              </button>
            </span>
          )}
          {mode === 'fire' && fresh && fresh !== 'current' && <span className="hm-alert">{fresh === 'outdated' ? 'Dados desatualizados' : 'Os dados podem estar atrasados'}</span>}
        </section>
        <button type="button" className="hm-indicators" aria-expanded={panelOpen} onClick={() => setPanelOpen((v) => !v)}>
          <Icon name="list-ordered" size={16} /> {mode === 'risk' ? 'Áreas de risco' : 'Fila de triagem'}{' '}
          <span className="hm-count">{loading && !data ? '…' : mode === 'risk' ? priorities.length : triage.length}</span>
        </button>
        {panelOpen && (
          <aside className="hm-panel" aria-label={mode === 'risk' ? 'Áreas de risco' : 'Fila de triagem'}>
            <button type="button" className="hm-panel__close" onClick={() => setPanelOpen(false)} aria-label="Fechar a lista">
              <Icon name="x" size={20} />
            </button>
            <h2>{mode === 'risk' ? 'Áreas de risco' : 'Fila de triagem'}</h2>
            {mode === 'risk' && alerts && (
              <p className="hm-sub">
                {`Áreas na vista: ${fmt(priorities.filter((c) => c.risk_tier === 'very_high').length)} muito alto · ${fmt(priorities.filter((c) => c.risk_tier === 'high').length)} alto`}
              </p>
            )}
            {mode === 'risk' && !alerts && !loading && <p className="hm-sub">Os níveis de risco não estão disponíveis nesta vista. Aproxime o mapa.</p>}
            {mode === 'fire' && data && (
              <p className="hm-sub">
                {triage.length === 0
                  ? 'Nenhuma ocorrência na vista com a força marcada.'
                  : `${fmt(triageCount.total)} ${triageCount.total === 1 ? 'ocorrência' : 'ocorrências'} na vista · ${fmt(triageCount.strong)} com fogo forte. Da mais forte para a mais fraca, pela potência.`}
              </p>
            )}
            {mode === 'risk' ? (
              groupByTier(priorities).map(({ tier, cells }) => {
                const open = groupOpen[tier] ?? tierStartsOpen(tier);
                const limit = groupShown[tier] ?? PAGE;
                return (
                  <section key={tier} className="hm-groupblock">
                    <button type="button" className="hm-grouphead" aria-expanded={open} onClick={() => setGroupOpen((o) => ({ ...o, [tier]: !open }))}>
                      <i className="hm-swatch" style={{ background: TIER_COLOR[tier] }} />
                      <strong>{TIER_LABEL[tier]}</strong>
                      <span>{fmt(cells.length)} áreas</span>
                      <Icon name="chevron-down" size={16} className={open ? 'hm-caret hm-caret--open' : 'hm-caret'} />
                    </button>
                    {open && (
                      <>
                        {cells.slice(0, limit).map(card)}
                        <p className="hm-sub">
                          Mostrando {Math.min(limit, cells.length)} de {fmt(cells.length)} áreas ({PAGE} por vez)
                        </p>
                        {cells.length > limit && (
                          <button type="button" className="hm-more" onClick={() => setGroupShown((g) => ({ ...g, [tier]: limit + PAGE }))}>
                            {`Ver mais ${PAGE}`}
                          </button>
                        )}
                      </>
                    )}
                  </section>
                );
              })
            ) : (
              <>
                {triage.slice(0, shown).map(triageCard)}
                {triage.length > 0 && (
                  <p className="hm-sub">
                    Mostrando {Math.min(shown, triage.length)} de {fmt(triage.length)} ocorrências ({PAGE} por vez)
                  </p>
                )}
                {triage.length > shown && (
                  <button type="button" className="hm-more" onClick={() => setShown((n) => n + PAGE)}>
                    {`Ver mais ${PAGE}`}
                  </button>
                )}
              </>
            )}
          </aside>
        )}
      </div>

      <div className="hm-layers" role="group" aria-label="Camadas para o combate">
        {(
          [
            ['wind', 'Vento agora', 'Setas mostram para onde o vento empurra o fogo (Open-Meteo, GFS/NOAA)', 'wind'],
            ['roads', 'Estradas e rios', 'Estradas, rios e lugares do OpenStreetMap', 'route'],
            ['slope', 'Inclinação', 'Inclinação do terreno pelo relevo SRTM da NASA; aparece de perto', 'mountain'],
          ] as const
        ).map(([id, label, title, icon]) => (
          <button key={id} type="button" aria-pressed={layers[id]} title={title} onClick={() => setLayers((l) => ({ ...l, [id]: !l[id] }))}>
            <Icon name={icon} size={16} />
            {label}
          </button>
        ))}
        {layers.wind && windInfo === 'error' && <span className="hm-layers__hint">Vento indisponível agora</span>}
        {layers.slope && (view?.zoom ?? 0) < SLOPE_MIN_ZOOM && <span className="hm-layers__hint">Aproxime para ver a inclinação</span>}
      </div>

      <div className="hm-zoom" role="toolbar" aria-label="Navegação do mapa">
        <button type="button" onClick={() => zoomBy(1)} aria-label="Aproximar" title="Aproximar">
          <Icon name="plus" size={20} />
        </button>
        <button type="button" onClick={() => zoomBy(-1)} aria-label="Afastar" title="Afastar">
          <Icon name="minus" size={20} />
        </button>
        <button
          type="button"
          onClick={() => mapRef.current?.setView([SURFACE_VIEW.latitude, SURFACE_VIEW.longitude], SURFACE_VIEW.zoom, { animate: false })}
          aria-label="Centralizar no Brasil"
          title="Centralizar no Brasil"
        >
          <Icon name="house" size={20} />
        </button>
        <button
          type="button"
          className={locating ? 'hm-zoom__on' : undefined}
          onClick={() => {
            closePinCard();
            setOpPanel(false);
            setMePanel((open) => !open);
          }}
          aria-expanded={mePanel}
          aria-label="Mostrar onde estou"
          title="Mostrar onde estou"
        >
          <Icon name="locate-fixed" size={20} />
        </button>
        <button
          type="button"
          className={opSession ? 'hm-zoom__on' : undefined}
          onClick={() => {
            closePinCard();
            setMePanel(false);
            setOpPanel((open) => !open);
          }}
          aria-expanded={opPanel}
          aria-label={opLabel}
          title={opLabel}
        >
          <Icon name="users" size={20} />
          {opWaiting > 0 && (
            <span className="hm-zoom__badge" aria-hidden="true">
              {opWaiting}
            </span>
          )}
        </button>
        <button
          type="button"
          className="hm-pin-tool"
          aria-label="Marcar um ponto: arraste o pino até o lugar no mapa"
          title="Arraste o pino até o lugar no mapa"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            pinDragStart.current = { x: event.clientX, y: event.clientY };
          }}
          onPointerMove={(event) => {
            const start = pinDragStart.current;
            if (start && (pinDrag || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6)) setPinDrag({ x: event.clientX, y: event.clientY });
          }}
          onPointerUp={(event) => {
            pinDragStart.current = null;
            if (!pinDrag) return;
            setPinDrag(null);
            pinDropped.current = true;
            dropPin({ x: event.clientX, y: event.clientY });
          }}
          onPointerCancel={() => {
            pinDragStart.current = null;
            setPinDrag(null);
          }}
          onClick={() => {
            // Depois de arrastar, o clique que o navegador manda não conta; um clique (ou Enter) solta no meio do mapa.
            if (pinDropped.current) pinDropped.current = false;
            else dropPin(null);
          }}
        >
          <Icon name="map-pin" size={20} />
        </button>
      </div>
      {pinDrag && (
        <div className="hm-pin-ghost" style={{ left: pinDrag.x, top: pinDrag.y }} aria-hidden="true">
          <Icon name="map-pin" size={24} />
        </div>
      )}

      {opPanel && (
        <OperationPanel
          session={opSession}
          initialCode={joinCode}
          notice={operation.notice}
          api={operationApi}
          origin={window.location.origin}
          path={window.location.pathname}
          onSession={(next) => {
            operation.setSession(next);
            forgetJoinCode();
          }}
          onClose={() => setOpPanel(false)}
          lines={opSession ? pendingLines(operation.outbox, pins, opSession.team.id) : []}
          waiting={operation.waiting}
          onRelay={(lines) => operation.queue((box) => queueRelay(box, lines))}
          reportEmail={operation.reportEmail}
          onEnd={operation.close}
        />
      )}

      {mePanel && (
        <section className="hm-me-panel" aria-label="Onde estou">
          <button type="button" className="hm-me-panel__close" onClick={() => setMePanel(false)} aria-label="Fechar">
            <Icon name="x" size={16} />
          </button>
          <h3>Onde estou</h3>
          {locating && role ? (
            <>
              <p>
                {`Você aparece como ${ROLE_LABEL[role].toLowerCase()}.`}{' '}
                {me ? `Precisão do GPS: ~${Math.round(me.accuracyM)} m.` : 'Buscando sua posição…'}
              </p>
              <button type="button" onClick={() => startLocating(role === 'command' ? 'field' : 'command')}>
                {role === 'command' ? 'Trocar para equipe em campo' : 'Trocar para centro de comando'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocating(false);
                  setMe(null);
                  setMePanel(false);
                }}
              >
                Parar de mostrar
              </button>
            </>
          ) : (
            <>
              <p>Mostra no mapa onde você está e a distância até cada fogo. A posição fica só neste aparelho.</p>
              <button type="button" className={role === 'command' ? 'hm-me-panel__last' : undefined} onClick={() => startLocating('command')}>
                <Icon name="flag" size={16} /> Estou no centro de comando
              </button>
              <button type="button" className={role === 'field' ? 'hm-me-panel__last' : undefined} onClick={() => startLocating('field')}>
                <Icon name="locate-fixed" size={16} /> Estou em campo, com a equipe
              </button>
            </>
          )}
          {meError && <p className="hm-me-panel__error">{meError}</p>}
        </section>
      )}

      {(pinDraft || openPin) && (
        <PinCard
          at={openPin ?? pinDraft!}
          kind={openPin?.kind ?? null}
          name={openPin?.name}
          updates={openPin?.updates}
          onMove={(lat, lon) => (openPin ? movePin(openPin.id, lat, lon) : setPinDraft({ lat, lon }))}
          onChoose={placePin}
          onSwitch={() => openPin && editPin(openPin.id, (pin) => ({ ...pin, kind: pin.kind === 'team' ? 'command' : 'team' }))}
          onRename={(name) => openPin && editPin(openPin.id, (pin) => ({ ...pin, name }))}
          onAddUpdate={(update) => openPin && updatePin(openPin, update)}
          operation={opSession && (openPin ? openPin.op : true) ? opSession.operation.name : null}
          author={openPin?.op?.team}
          canEdit={openPin ? canEdit(openPin, opSession) : true}
          kinds={opSession?.team.role === 'crew' ? ['team'] : ['team', 'command', 'planned_front']}
          onRemove={() => {
            if (openPin) setPins((list) => list.filter((pin) => pin.id !== openPin.id));
            setPinOpen(null);
          }}
          onClose={closePinCard}
        />
      )}

      <p className="hm-zoom-hint" data-on={zoomHint ? 'true' : 'false'} aria-hidden={!zoomHint}>
        {touch ? 'Use dois dedos para aproximar ou afastar' : 'Role para cima para aproximar, para baixo para afastar'}
      </p>

      {announced && (
        <button type="button" className="hm-announce" onClick={onNext}>
          O calendário abaixo agora mostra <b>{announced}</b> · Ver
        </button>
      )}

      <button type="button" className="hm-next" onClick={onNext}>
        Ver a temporada nesta área
        <Icon name="chevron-down" size={20} />
      </button>

      <footer ref={footRef} className="hm-footnote">
        {mode === 'fire' ? (
          <span>Os focos recentes (NASA FIRMS, VIIRS) ainda podem mudar. O satélite não separa incêndio de queima agrícola.</span>
        ) : (
          <span>
            As faixas mostram quantas vezes houve fogo significativo depois, nos dados passados (Brasil, 2021–2024):{' '}
            {TIERS.map((t) => {
              const share = risk?.tiers.find((x) => x.tier === t)?.historical_share;
              return share != null ? `${TIER_LABEL[t]} ${Math.round(share * 100)}%` : null;
            })
              .filter(Boolean)
              .join(' · ')}
            . {risk && `Calculado em ${brasiliaLabel(risk.scored_at)} (Brasília).`} <a href="metodo/">Quão confiável é isso?</a>
          </span>
        )}
        <span>
          Dados: NASA FIRMS · <a href="#credits">Dados e créditos</a>
        </span>
      </footer>
    </div>
  );
}
