import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useMediaQuery } from '../ui/useMediaQuery';
import { chapterAt, journeyProgress, MAP_ARRIVAL_HOLD, smoothPhase, STACKED_OPENING_MAX_WIDTH } from './globeTransition';
import { prefersReducedMotion } from './heroIntro';
import { parseAreaLink } from './mapLink';
import { OPENING_AUDIENCE, OPENING_CHAPTERS, OPENING_DATA_CREDIT } from './openingCopy';

const OrbitalScene = lazy(() => import('./OrbitalScene'));
const loadHeroMap = () => import('./HeroMap');
const HeroMap = lazy(loadHeroMap);

// Quando a pessoa começa a rolar, o código do mapa e o Leaflet já vêm, para o mapa abrir sem espera.
let mapCodeRequested = false;
function preloadMapCode() {
  if (mapCodeRequested) return;
  mapCodeRequested = true;
  void loadHeroMap().catch(() => undefined);
  void import('../controls/leafletLoader').then(({ loadLeafletWithGeoman }) => loadLeafletWithGeoman()).catch(() => undefined);
}

function goToExplorer() {
  document.getElementById('explore')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

// Abertura: o globo com o Aqua (MODIS) e o Suomi NPP (VIIRS) em órbita desce até o Brasil conforme o scroll.
export function OrbitalOpening() {
  const section = useRef<HTMLElement>(null);
  const progress = useRef(0);
  const [chapter, setChapter] = useState(0);
  const [mapActive, setMapActive] = useState(false);
  const [mountMap, setMountMap] = useState(false);
  // Um link de área compartilhado abre direto no mapa: o globo 3D (three.js e a textura da Terra) só carrega se a
  // pessoa subir de volta. Com movimento reduzido o mapa não abre, então o globo vem sempre.
  const [areaLink] = useState(() => Boolean(parseAreaLink(window.location.search)) && !prefersReducedMotion());
  const jumped = useRef(false);
  const [showScene, setShowScene] = useState(!areaLink);
  // Sem botão de pausa (pedido do Eduardo): o globo para sozinho só com movimento reduzido.
  const [playing] = useState(() => !prefersReducedMotion());
  // A mesma regra de openingLayout, que a cena usa para enquadrar o globo.
  const stacked = useMediaQuery(`(max-width: ${STACKED_OPENING_MAX_WIDTH}px)`);

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    let frame = 0;
    let previous = performance.now();
    // Fora da tela (o usuário já está no calendário) o loop não mede nem atualiza nada, como a cena 3D.
    let onScreen = true;
    const visibility =
      typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => { onScreen = entry?.isIntersecting ?? true; });
    visibility?.observe(element);
    const update = () => {
      frame = requestAnimationFrame(update);
      if (!onScreen) {
        previous = performance.now();
        return;
      }
      // A descida usa a altura da seção sem a parada final, em que o mapa em tela cheia fica à mostra.
      const target = journeyProgress(element.getBoundingClientRect().top, element.offsetHeight - window.innerHeight * MAP_ARRIVAL_HOLD, window.innerHeight);
      const now = performance.now();
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      const value = prefersReducedMotion() ? target : progress.current + (target - progress.current) * (1 - Math.exp(-delta * 9));
      progress.current = Math.abs(target - value) < 0.001 ? target : value;
      element.style.setProperty('--journey-progress', progress.current.toFixed(3));
      element.style.setProperty('--map-blend', smoothPhase(progress.current, 0.9, 0.98).toFixed(3));
      if (progress.current > 0.02) preloadMapCode();
      if (progress.current > 0.4) setMountMap(true);
      if ((!areaLink || jumped.current) && target < 0.99) setShowScene(true);
      setMapActive(progress.current >= 0.98 && target >= 0.98);
      // Com movimento reduzido a seção não rola: o capítulo muda só pelos botões.
      if (!prefersReducedMotion()) setChapter(chapterAt(progress.current));
    };
    update();
    return () => {
      cancelAnimationFrame(frame);
      visibility?.disconnect();
    };
  }, []);

  // A shared area link skips the globe: the page goes to the end of the descent, where the map is open.
  // After the page loads, or the browser puts the scroll back where it was; 'instant', because the page has
  // `scroll-behavior: smooth` and a smooth scroll is cut short while the page still loads.
  useEffect(() => {
    const element = section.current;
    if (!element || !parseAreaLink(window.location.search)) return;
    window.history.scrollRestoration = 'manual';
    let timer = 0;
    const go = () => {
      timer = window.setTimeout(() => {
        window.scrollTo({ top: window.scrollY + element.getBoundingClientRect().top + element.offsetHeight - window.innerHeight, behavior: 'instant' });
        jumped.current = true;
      });
    };
    if (document.readyState === 'complete') go();
    else window.addEventListener('load', go, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('load', go);
    };
  }, []);

  const content = OPENING_CHAPTERS[chapter] ?? OPENING_CHAPTERS[0];

  return (
    <section ref={section} className="opening" data-layout={stacked ? 'stacked' : 'side'} aria-labelledby="opening-title">
      <div className="opening__sticky">
        {showScene ? (
          <Suspense fallback={<div className="orbital-canvas" />}>
            <OrbitalScene playing={playing} progress={progress} />
          </Suspense>
        ) : (
          <div className="orbital-canvas" />
        )}
        {mountMap && !prefersReducedMotion() && (
          <Suspense fallback={null}>
            <HeroMap active={mapActive} onNext={goToExplorer} />
          </Suspense>
        )}
        <div className="opening__copy">
          <p className="opening__kicker">{OPENING_AUDIENCE}</p>
          <h1 id="opening-title" className="opening__brand">
            firesync<span>.</span>
          </h1>
          <div className="opening__chapter" key={chapter} aria-live="polite">
            <p className="opening__label">{content.label}</p>
            <h2>
              {content.title[0]}
              <br />
              {content.title[1]}
            </h2>
            <p>{content.copy}</p>
          </div>
          <button type="button" className="btn btn--primary" onClick={goToExplorer}>
            Explore uma área
          </button>
          <p className="opening__credit">{OPENING_DATA_CREDIT}</p>
        </div>
        <p className="opening__foot">Terra e satélites: NASA · Escala e órbitas ilustrativas</p>
      </div>
    </section>
  );
}
