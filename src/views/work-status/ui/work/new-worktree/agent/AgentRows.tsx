import { useEffect, useRef } from 'react';
import { Check, ChevronRight, Search, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { UsedLimit } from '@/features/agent-accounts';
import { cn } from '@/shared/lib/cn';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { menuRow, menuRowNote, menuRule } from '@/shared/ui/surfaces/menu-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { agentOf, type TaskAgent, USUAL_AGENT } from '@/shared/lib/started-work/task-agents';
import { TaskAgentMark, useTaskAgentName } from '@/widgets/work-monitor';

import { AgentsLink } from '../../AgentsLink';
import type { StartAccount } from '../use-start-accounts';

export const TERMINAL = 'terminal';
const rowOf = (isChosen: boolean) => menuRow('app', { className: cn('min-h-10 in-data-tight:min-h-9 hover:bg-[color:var(--color-overlay-2)]', isChosen && 'bg-[color:var(--color-overlay-3)] hover:bg-[color:var(--color-overlay-3)]') });
const ROW = rowOf(false);
/** No account has such an id. */
export const idOfAgent = (agent: TaskAgent) => `agent:${agent}`;

export interface AgentHere {
  agent: TaskAgent;
  tellsByItself: boolean;
}

export interface AgentRowsProps {
  /** Claude Code by account; empty where it is not on this computer. */
  accounts: readonly StartAccount[];
  accountName: (account: StartAccount) => string | null;
  /** The other ones on this computer. */
  agents: readonly AgentHere[];
  /** An account's id, `idOfAgent` of another agent, or `TERMINAL`. */
  chosen: string | null;
  onChoose: (id: string) => void;
  onPress: () => void;
  /** How many more there are to look through; `null` until it is known. */
  otherCount: number | null;
  onFind: () => void;
  /** Where the keys are as it shows. */
  startsAt: 'find' | 'chosen' | null;
}

/** Who can take the task, those that tell when they end or ask apart from those a person has to look at. */
export function AgentRows({ accounts, accountName, agents, chosen, onChoose, onPress, otherCount, onFind, startsAt }: AgentRowsProps) {
  const t = useTranslations('workStatus.startWork');
  const words = useTranslations('workStatus.otherAgents');
  const nameOfAgent = useTaskAgentName();
  const telling = agents.filter(({ tellsByItself }) => tellsByItself);
  const silent = agents.filter(({ tellsByItself }) => !tellsByItself);
  const ids = [...accounts.filter(({ canOpen }) => canOpen).map(({ id }) => id), ...[...telling, ...silent].map(({ agent }) => idOfAgent(agent)), TERMINAL];
  const group = useRovingRadioGroup<string | null>({ value: chosen, values: ids, onChange: (id) => id !== null && onChoose(id) });
  const find = useRef<HTMLButtonElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  useEffect(() => {
    rows.current?.querySelector('[aria-checked=true]')?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  useEffect(() => {
    const control = startsAt === 'find' ? find.current : startsAt === 'chosen' ? rows.current?.querySelector<HTMLElement>('[aria-checked=true]') : null;
    control?.focus({ preventScroll: true });
  }, [startsAt]);
  const radio = (id: string) => {
    const { onClick, ...props } = group.itemProps(ids.indexOf(id));
    return {
      ...props,
      onClick: () => {
        onClick();
        onPress();
      },
    };
  };
  const mark = (id: string) => (id === chosen ? <Check size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-primary)]!" /> : <span aria-hidden className="size-3.5 flex-none" />);
  const other = ({ agent }: AgentHere) => {
    const id = idOfAgent(agent);
    const hasNote = agentOf(agent)?.asksToTrustHooks === true;
    return (
      <button key={id} type="button" data-testid="new-worktree-other-agent" data-agent={agent} {...radio(id)} className={cn(rowOf(id === chosen), hasNote && 'min-h-13 in-data-tight:min-h-12')}>
        <TaskAgentMark program={agent} size="control" />
        <span className="grid min-w-0 flex-1">
          <span className="truncate">{nameOfAgent(agent)}</span>
          {hasNote ? <span data-testid="new-worktree-hooks-note" className={menuRowNote('app')}>{t('start.hooksFirst')}</span> : null}
        </span>
        {mark(id)}
      </button>
    );
  };
  return (
    <div ref={rows} {...group.groupProps} aria-label={t('agent')}>
      <GroupHeading>{words('tells')}</GroupHeading>
      {accounts.length === 0 ? <div className="flex min-h-10 items-center justify-between gap-3 px-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">{t('agentMissing', { program: nameOfAgent(USUAL_AGENT.command) })}<AgentsLink door="setUp" /></div> : null}
      {accounts.map((account) => {
        const name = accountName(account);
        return (
          <button key={account.id} type="button" data-testid="new-worktree-account" data-account={account.id} {...(account.canOpen ? radio(account.id) : { role: 'radio', 'aria-checked': false, disabled: true })} className={rowOf(account.id === chosen)}>
            <TaskAgentMark program={USUAL_AGENT.command} size="control" />
            {/* The name is what a person chooses by, so the usage goes under it before it is cut. */}
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
              <span title={name ?? undefined} className="mr-auto flex min-w-0 max-w-full items-baseline gap-1.5">
                <span className="flex-none">{nameOfAgent(USUAL_AGENT.command)}</span>
                {name === null ? null : <span className="truncate text-[color:var(--color-text-tertiary)]">{name}</span>}
              </span>
              <span className="flex flex-none items-center gap-3">{account.limits.map((limit) => <PlanBar key={limit.window} limit={limit} />)}</span>
            </span>
            {mark(account.id)}
          </button>
        );
      })}
      {telling.map(other)}
      {silent.length > 0 ? (
        <>
          <div role="separator" className={menuRule('app')} />
          <GroupHeading>{words('looks')}</GroupHeading>
          {silent.map(other)}
        </>
      ) : null}
      <div role="separator" className={menuRule('app')} />
      <button ref={find} type="button" data-testid="new-worktree-find-agent" onClick={onFind} className={ROW}>
        <Search aria-hidden />
        <span className="min-w-0 flex-1 truncate">{words('others')}</span>
        {otherCount === null ? null : <span className="text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{otherCount}</span>}
        <ChevronRight aria-hidden className="size-3.5!" />
      </button>
      <button type="button" data-testid="new-worktree-terminal-only" {...radio(TERMINAL)} className={rowOf(TERMINAL === chosen)}>
        <SquareTerminal aria-hidden />
        <span className="min-w-0 flex-1 truncate">{t('terminalOnly')}</span>
        {mark(TERMINAL)}
      </button>
    </div>
  );
}

function GroupHeading({ children }: { children: string }) {
  return <p className="px-2.5 pb-1 pt-2.5 text-label font-[var(--font-weight-emphasis)] leading-label text-[color:var(--color-text-secondary)]">{children}</p>;
}

/** How much of one window of a plan is used. */
function PlanBar({ limit: { window, percent, level } }: { limit: UsedLimit }) {
  const t = useTranslations('workStatus.startWork.start');
  return (
    <span className={cn('flex items-center gap-1.5 text-label leading-label tabular-nums', level === 'warning' ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]')}>
      {t(window)}
      <span aria-hidden className="h-1 w-8 overflow-hidden rounded-full bg-[color:var(--color-overlay-3)]"><span className="block h-full rounded-full bg-current" style={{ width: `${Math.min(100, percent)}%` }} /></span>
      {percent}%
    </span>
  );
}
