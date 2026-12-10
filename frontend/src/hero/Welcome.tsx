import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { prefersReducedMotion } from './heroIntro';
import PlaceSearchBox from './PlaceSearchBox';
import type { StartChoice } from './startView';
import { HINT_MS, wheelGate } from './wheelGesture';

const OrbitalScene = lazy(() => import('./OrbitalScene'));

/** Quanto dura a descida do globo até o Brasil, ou a subida de volta (ms). */
const LEAVE_MS = 1400;

/** Anima o `progress` da cena (0 = o globo de longe, 1 = o Brasil no zoom do mapa) de `from` até `to`. */
function animateProgress(progress: { current: number }, from: number, to: number, ms: number) {
  if (ms <= 0) {
    progress.current = to;
    return;
  }
  const start = performance.now();
  const step = () => {
    const t = Math.min(1, (performance.now() - start) / ms);
    progress.current = from + (to - from) * t * t * (3 - 2 * t);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// O mundo com o Aqua (MODIS) e o Suomi NPP (VIIRS) em órbita, a proposta de valor e a pergunta da localização. Na
// primeira visita abre o site; depois, volta quando a pessoa afasta o mapa além do Brasil (`rising`: o globo sobe do
// Brasil). Escolhida a saída, o globo desce até o Brasil e o mapa, que está por baixo, assume.
export function Welcome({ onDone, rising = false }: { onDone: (choice: StartChoice) => void; rising?: boolean }) {
  const progress = useRef(rising ? 1 : 0);
  const leavingRef = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const [risingNow, setRisingNow] = useState(rising);
  const first = useRef<HTMLButtonElement>(null);
  const [playing] = useState(() => !prefersReducedMotion());

  useEffect(() => {
    if (!rising) return;
    const ms = prefersReducedMotion() ? 0 : LEAVE_MS;
    animateProgress(progress, 1, 0, ms);
    const done = window.setTimeout(() => setRisingNow(false), ms);
    return () => window.clearTimeout(done);
  }, [rising]);

  const choose = useCallback(
    (choice: StartChoice) => {
      if (leavingRef.current) return;
      leavingRef.current = true;
      setLeaving(true);
      const ms = prefersReducedMotion() ? 0 : LEAVE_MS;
      animateProgress(progress, progress.current, 1, ms);
      // O resto do giro que desceu o globo não age no mapa.
      wheelGate.hold();
      window.setTimeout(() => onDone(choice), ms);
    },
    [onDone],
  );

  useEffect(() => {
    first.current?.focus();
    // A página não rola por baixo da abertura.
    document.documentElement.classList.add('welcome-open');
    // Esc fecha a abertura e mostra o Brasil; dentro da busca, o Esc só fecha a lista de lugares.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !(event.target instanceof Element && event.target.closest('.hm-search'))) choose({ kind: 'brazil' });
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.classList.remove('welcome-open');
    };
  }, [choose]);

  // Quem prefere o zoom não fica preso na pergunta. No computador, só rolar para cima aproxima, como no mapa: rolar
  // para cima (ou a pinça do trackpad) desce o globo até o Brasil; rolar para baixo só lembra o aviso. No celular,
  // deslizar o dedo para cima (o gesto de rolar a página) ou afastar dois dedos desce. O resto do giro que fez uma
  // passagem entre globo e mapa não conta (`wheelGate`).
  const touchStart = useRef<{ y: number; spread: number } | null>(null);
  const zoomIn = (target: EventTarget) => {
    if (risingNow || (target instanceof Element && target.closest('.hm-search'))) return;
    choose({ kind: 'brazil' });
  };
  const [touch] = useState(() => window.matchMedia?.('(pointer: coarse)').matches ?? false);
  const hint = touch ? 'Deslize o dedo para cima para ver o mapa' : rising ? 'Role para cima para voltar ao mapa' : 'Role para cima para ver o mapa';
  // O aviso fica poucos segundos na tela e volta quando a pessoa rola para o lado que não leva ao mapa.
  const [hintOn, setHintOn] = useState(true);
  const hintTimer = useRef(0);
  const flashHint = useCallback(() => {
    setHintOn(true);
    window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHintOn(false), HINT_MS);
  }, []);
  useEffect(() => {
    if (!risingNow) flashHint();
    return () => window.clearTimeout(hintTimer.current);
  }, [risingNow, flashHint]);
  const onWheel = (event: React.WheelEvent) => {
    if (wheelGate.pass() === 'held') return;
    if (event.deltaY < 0) zoomIn(event.target);
    else if (event.deltaY > 0 && !risingNow) flashHint();
  };
  const spread = (touches: React.TouchList) => {
    const a = touches[0];
    const b = touches[1];
    return a && b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0;
  };

  return (
    <section
      className="welcome"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-question"
      data-leaving={leaving ? 'true' : 'false'}
      data-rising={risingNow ? 'true' : 'false'}
      onWheel={onWheel}
      onTouchStart={(event) => {
        touchStart.current = { y: event.touches[0]?.clientY ?? 0, spread: spread(event.touches) };
      }}
      onTouchMove={(event) => {
        const start = touchStart.current;
        if (!start) return;
        const swipedUp = event.touches.length === 1 && start.y - (event.touches[0]?.clientY ?? start.y) > 40;
        const pinchedOut = start.spread > 0 && spread(event.touches) > start.spread * 1.25;
        if (swipedUp || pinchedOut) zoomIn(event.target);
      }}
    >
      <div className="welcome__globe">
        <Suspense fallback={null}>
          <OrbitalScene playing={playing} progress={progress} stackedShift={-60} />
        </Suspense>
      </div>
      <div className="welcome__copy">
        <div>
          <p className="welcome__kicker">firesync · NASA Space Apps 2026</p>
          <h2>
            Cada minuto conta.
            <br />
            O satélite vê o fogo. Quem combate atualiza o mapa.
          </h2>
        </div>
        <p className="welcome__lead">O firesync junta os dados da NASA e os informes das equipes de campo num só mapa, para o comando decidir com a informação mais recente e agir antes que o fogo cresça.</p>
        <div className="welcome__ask">
          <h3 id="welcome-question">Quer ver o fogo perto de você?</h3>
          <button ref={first} type="button" className="btn btn--primary welcome__me" onClick={() => choose({ kind: 'me' })}>
            <Icon name="locate-fixed" size={20} />
            Usar minha localização
          </button>
          <small>O navegador pede permissão. A posição fica só neste aparelho.</small>
          <div className="welcome__search">
            <span>ou busque um lugar</span>
            <PlaceSearchBox onPick={(place) => choose({ kind: 'place', place })} />
          </div>
          <button type="button" className="welcome__skip" onClick={() => choose({ kind: 'brazil' })}>
            Ver o Brasil inteiro
          </button>
        </div>
      </div>
      <p className="welcome__hint" data-on={hintOn && !risingNow ? 'true' : 'false'} aria-hidden={!hintOn}>
        <Icon name="arrow-up" size={16} />
        {hint}
      </p>
    </section>
  );
}
