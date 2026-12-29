import { useFormatter, useTranslations } from 'use-intl';

import type { NamedAgent } from '@/shared/contract/agent-harness';
import { controlClass } from '@/shared/ui';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import type { DayGrid } from '../model/day-grid';
import { NAMED_AGENTS } from '../model/named-agents';

/** Each agent with its days; a press leaves that agent's days alone bright, and a second one all of them. */
export function AgentNames({ agents, chosen, onChoose }: { agents: DayGrid['agents']; chosen: NamedAgent | null; onChoose: (agent: NamedAgent | null) => void }) {
  const t = useTranslations('myConstellation.agents');
  const format = useFormatter();
  return (
    <div data-testid="agent-names" className="flex flex-wrap items-center gap-1">
      {agents.map(({ agent, days }) => (
        <button
          key={agent}
          type="button"
          aria-pressed={chosen === agent}
          aria-label={t('only', { agent: NAMED_AGENTS[agent].name })}
          data-agent={agent}
          onClick={() => onChoose(chosen === agent ? null : agent)}
          className={controlClass({
            shape: 'segment',
            size: 'lg',
            tone: chosen === agent ? 'strong' : 'secondary',
            hoverSurface: 'lift',
            className: chosen === agent ? 'gap-1.5 bg-[color:var(--color-raised)] px-2.5 hover:bg-[color:var(--color-raised)]' : 'gap-1.5 px-2.5',
          })}
        >
          <MakerMark src={NAMED_AGENTS[agent].mark} size="line" ink={chosen === agent ? 'primary' : 'secondary'} />
          {NAMED_AGENTS[agent].name}
          <span className="tabular-nums text-[color:var(--color-text-tertiary)]">{t('days', { count: days, shown: format.number(days) })}</span>
        </button>
      ))}
    </div>
  );
}
