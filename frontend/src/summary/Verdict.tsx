import type { RecentWindow } from '../api/types';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/icons';
import type { TypicalStatus } from './summaryModel';
import { buildVerdict } from './verdictModel';

// A forma do ícone muda junto com a cor, para não depender só da cor (RD04).
const ICONS: Record<TypicalStatus, IconName> = { above: 'trending-up', within: 'equal', below: 'trending-down' };

interface VerdictProps {
  window: RecentWindow;
  areaLabel: string;
}

export function Verdict({ window, areaLabel }: VerdictProps) {
  const verdict = buildVerdict(window);
  return (
    <section className={`verdict verdict--${verdict.status}`} aria-label="Fogo agora">
      <span className="verdict__icon" aria-hidden="true">
        <Icon name={ICONS[verdict.status]} size={24} />
      </span>
      <div className="verdict__body">
        <p className="verdict__area">{areaLabel}</p>
        <h3 className="verdict__headline">{verdict.headline}</h3>
        <p className="verdict__sentence">{verdict.sentence}</p>
        <a className="verdict__why" href="#summary-question">
          Por quê? Veja os números
        </a>
      </div>
    </section>
  );
}
