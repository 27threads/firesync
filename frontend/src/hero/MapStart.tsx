import { lazy, Suspense, useState } from 'react';
import { browserStorage, markWelcomed, shouldWelcome, type StartChoice } from './startView';
import { Welcome } from './Welcome';

const HeroMap = lazy(() => import('./HeroMap'));

// A primeira tela: o mapa do fogo, com a abertura do globo por cima na primeira visita. O mapa carrega por baixo
// enquanto a pessoa lê, e recebe a escolha dela (ir até ela, a um lugar ou ver o Brasil). Afastar o mapa além do
// Brasil sobe de volta ao globo visto de longe, com a mesma pergunta.
export function MapStart({ onNext }: { onNext: () => void }) {
  const [welcome, setWelcome] = useState<'first' | 'rising' | null>(() =>
    shouldWelcome(browserStorage(), window.location.search) ? 'first' : null,
  );
  const [start, setStart] = useState<StartChoice | null>(null);
  return (
    <>
      <Suspense fallback={null}>
        <HeroMap active onNext={onNext} start={start} onLeaveToGlobe={() => setWelcome('rising')} covered={welcome !== null} />
      </Suspense>
      {welcome && (
        <Welcome
          key={welcome}
          rising={welcome === 'rising'}
          onDone={(choice) => {
            markWelcomed(browserStorage());
            setStart(choice);
            setWelcome(null);
          }}
        />
      )}
    </>
  );
}
