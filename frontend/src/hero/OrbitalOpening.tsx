import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useMediaQuery } from '../ui/useMediaQuery';
import { chapterAt, journeyProgress, STACKED_OPENING_MAX_WIDTH } from './globeTransition';
import { prefersReducedMotion } from './heroIntro';
import { OPENING_AUDIENCE, OPENING_CHAPTERS, OPENING_DATA_CREDIT } from './openingCopy';

const OrbitalScene = lazy(() => import('./OrbitalScene'));

function backToMap() {
  document.getElementById('top')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

// "Sobre": o globo com o Aqua (MODIS) e o Suomi NPP (VIIRS) em órbita desce até o Brasil conforme o scroll. Desde a
// fase 1 (09/12/2026) a página abre no mapa; o globo conta a história de onde vêm os dados, abaixo do painel da área.
export function OrbitalOpening() {
  const section = useRef<HTMLElement>(null);
  const progress = useRef(0);
  const [chapter, setChapter] = useState(0);
  // O globo 3D (three.js e a textura da Terra) só carrega quando a seção chega perto da tela.
  const [showScene, setShowScene] = useState(false);
  // Sem botão de pausa (pedido do Eduardo): o globo para sozinho só com movimento reduzido.
  const [playing] = useState(() => !prefersReducedMotion());
  // A mesma regra de openingLayout, que a cena usa para enquadrar o globo.
  const stacked = useMediaQuery(`(max-width: ${STACKED_OPENING_MAX_WIDTH}px)`);

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    let frame = 0;
    let previous = performance.now();
    // Fora da tela o loop não mede nem atualiza nada, como a cena 3D.
    let onScreen = false;
    const visibility =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            ([entry]) => {
              onScreen = entry?.isIntersecting ?? true;
              if (onScreen) setShowScene(true);
            },
            { rootMargin: '100% 0px' },
          );
    if (visibility) visibility.observe(element);
    else {
      onScreen = true;
      setShowScene(true);
    }
    const update = () => {
      frame = requestAnimationFrame(update);
      if (!onScreen) {
        previous = performance.now();
        return;
      }
      const target = journeyProgress(element.getBoundingClientRect().top, element.offsetHeight, window.innerHeight);
      const now = performance.now();
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      const value = prefersReducedMotion() ? target : progress.current + (target - progress.current) * (1 - Math.exp(-delta * 9));
      progress.current = Math.abs(target - value) < 0.001 ? target : value;
      element.style.setProperty('--journey-progress', progress.current.toFixed(3));
      // Com movimento reduzido a seção não rola: fica no primeiro capítulo.
      if (!prefersReducedMotion()) setChapter(chapterAt(progress.current));
    };
    update();
    return () => {
      cancelAnimationFrame(frame);
      visibility?.disconnect();
    };
  }, []);

  const content = OPENING_CHAPTERS[chapter] ?? OPENING_CHAPTERS[0];

  return (
    <section ref={section} className="opening" data-layout={stacked ? 'stacked' : 'side'}>
      <div className="opening__sticky">
        {showScene ? (
          <Suspense fallback={<div className="orbital-canvas" />}>
            <OrbitalScene playing={playing} progress={progress} />
          </Suspense>
        ) : (
          <div className="orbital-canvas" />
        )}
        <div className="opening__copy">
          <p className="opening__kicker">{OPENING_AUDIENCE}</p>
          <p className="opening__brand">
            firesync<span>.</span>
          </p>
          <div className="opening__chapter" key={chapter} aria-live="polite">
            <p className="opening__label">{content.label}</p>
            <h2>
              {content.title[0]}
              <br />
              {content.title[1]}
            </h2>
            <p>{content.copy}</p>
          </div>
          <button type="button" className="btn btn--primary" onClick={backToMap}>
            Voltar ao mapa
          </button>
          <p className="opening__credit">{OPENING_DATA_CREDIT}</p>
        </div>
        <p className="opening__foot">Terra e satélites: NASA · Escala e órbitas ilustrativas</p>
      </div>
    </section>
  );
}
