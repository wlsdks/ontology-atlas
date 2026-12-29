import type { ReactNode } from 'react';
import { Maximize2, Play, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { IconButton } from '@/shared/ui';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { Startable } from '../../../model/work/started-programs';
import { FOCUS_CLASS } from '../work-classes';
import type { Startables } from './use-startables';

const MOST_AGENTS = 2;

/** Over the terminal at the page's foot: what a press starts in it, and the way to the whole page of it. */
export function TerminalFootHead({ startables, onStart, onEnlarge }: { startables: Startables | null; onStart: (program: Startable) => void; onEnlarge: () => void }) {
  const t = useTranslations('workStatus.startWork');
  const command = startables?.commands?.[0];
  return (
    <div data-testid="work-terminal-head" onDoubleClick={({ target }) => { if (!(target as HTMLElement).closest('button')) onEnlarge(); }} className="flex h-11 flex-none items-center gap-1 pl-4 pr-2">
      <h3 className="mr-auto flex min-w-0 items-center gap-2 text-body leading-body text-[color:var(--color-text-secondary)]"><SquareTerminal size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" /><span className="truncate">{t('terminalInFolder')}</span></h3>
      {startables?.agents.slice(0, MOST_AGENTS).map((agent, index) => (
        <FootPress key={agent.line} icon={<AgentMark tool={agent.agent!} size="control" />} title={t('changesFolder')} className={index > 0 ? '@max-[45rem]:hidden' : undefined} onPress={() => onStart(agent)}>{agent.name}</FootPress>
      ))}
      {command ? <FootPress icon={<Play size={ICON_SIZE.md} aria-hidden />} title={command.text} className="font-terminal text-code" onPress={() => onStart(command)}>{command.name}</FootPress> : null}
      <IconButton label={t('start.enlarge')} title={t('start.enlarge')} size="md" data-testid="work-terminal-enlarge" onClick={onEnlarge}><Maximize2 size={ICON_SIZE.md} aria-hidden /></IconButton>
    </div>
  );
}

function FootPress({ icon, title, className, onPress, children }: { icon: ReactNode; title?: string; className?: string; onPress: () => void; children: ReactNode }) {
  return (
    <button type="button" data-testid="work-foot-start" title={title} onClick={onPress} className={cn('flex h-8 min-w-0 max-w-48 items-center gap-2 rounded-chip px-2.5 text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS, className)}>
      {icon}
      <span className="truncate">{children}</span>
    </button>
  );
}
