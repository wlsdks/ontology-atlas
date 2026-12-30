import { useEffect, useState, type ReactNode } from 'react';
import { Play } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { OpenTerminal } from '@/features/terminal';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { Startable } from '../../../model/work/started-programs';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { FOCUS_CLASS } from '../work-classes';
import type { StartableAgent, Startables } from './use-startables';

const SLOW_MS = 2000;

/** Where the first empty row under the prompt begins, in the pane; `null` before a prompt stands. */
function useUnderPrompt(terminal: OpenTerminal): number | null {
  const [stands, setStands] = useState(false);
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => terminal.onPrompt(() => setStands(true)), [terminal]);
  useEffect(() => {
    if (!stands) return undefined;
    const place = () => {
      const grid = terminal.grid();
      if (grid) setTop((grid.lastRow + 1) * grid.rowHeight);
    };
    place();
    return terminal.onGrid(place);
  }, [stands, terminal]);
  return top;
}

/** On the empty rows under the first prompt: what a press starts at it. No line of it is output, so none is left behind. */
export function StartLines({ terminal, startables, onStart }: { terminal: OpenTerminal; startables: Startables | null; onStart: (program: Startable) => void }) {
  const t = useTranslations('workStatus.startWork');
  const top = useUnderPrompt(terminal);
  const [isSlow, setIsSlow] = useState(false);
  useTimeout(() => setIsSlow(true), { after: SLOW_MS });
  if (top === null) return isSlow ? <p role="status" data-testid="work-shell-starts" className="pointer-events-none absolute top-15 left-(--terminal-inset) text-body leading-body text-[color:var(--color-text-tertiary)]">{t('shellStarts')}</p> : null;
  const { agents = [], commands = null } = startables ?? {};
  if (commands === null) return null;
  return (
    <div data-testid="work-start-lines" className="motion-swap-in pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden px-[calc(var(--terminal-inset)-14px)]" style={{ top: `calc(var(--terminal-inset-y) + ${top}px + 20px)` }}>
      <div className="pointer-events-auto max-h-full overflow-y-auto [scrollbar-width:none]">
        {agents.length > 0 ? (
          <ul aria-label={t('tabs.agents')} className="mb-5">
            {agents.map((agent) => (
              <Line key={agent.line} icon={<AgentMark tool={agent.agent!} size="control" />} name={agent.name} isAgent onPress={() => onStart(agent)}><AgentFact agent={agent} /></Line>
            ))}
          </ul>
        ) : null}
        {commands.length > 0 ? (
          <ul aria-label={t('tabs.commands')}>
            {commands.map((command) => <Line key={command.line} icon={<Play size={ICON_SIZE.md} />} name={command.name} title={command.text} onPress={() => onStart(command)}>{command.text}</Line>)}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function Line({ icon, name, title, isAgent = false, onPress, children }: { icon: ReactNode; name: string; title?: string; isAgent?: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <li>
      {/* The keyboard stays in the terminal, where the next key belongs. */}
      <button type="button" data-testid="work-start-line" title={title} onMouseDown={(event) => event.preventDefault()} onClick={onPress} className={cn('grid h-10 w-full grid-cols-[28px_182px_minmax(0,1fr)] items-center rounded-card px-3.5 text-left font-terminal text-terminal leading-terminal text-[color:var(--color-text-tertiary)] transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
        <span aria-hidden className="flex">{icon}</span>
        <span className={cn('truncate pr-3', isAgent ? 'font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
        <span className="truncate">{children}</span>
      </button>
    </li>
  );
}

function AgentFact({ agent: { isSignedOut, isAccountUnknown, usage } }: { agent: StartableAgent }) {
  const t = useTranslations('workStatus.startWork.tabs');
  if (isAccountUnknown) return t('accountUnknown');
  if (isSignedOut) return t('signIn');
  return usage?.limits.map(({ window, percent }) => <span key={window} className="motion-swap-in mr-7 tabular-nums">{t(window, { percent })}</span>) ?? null;
}
