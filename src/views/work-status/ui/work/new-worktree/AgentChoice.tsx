import { useId } from 'react';
import { Check, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { UsedLimit } from '@/features/agent-accounts';
import { CLAUDE_MODELS } from '@/features/agent-talk';
import { rulesOfValue, useRulesOptions, usualRulesOf, valueOfRules } from '@/features/rule-versions';
import type { SavedRules } from '@/shared/contract/new-tasks';
import { cn } from '@/shared/lib/cn';
import { type AgentCommand, agentOf, nextAgentPreference, USUAL_AGENT } from '@/shared/lib/started-work/task-agents';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { Select } from '@/shared/ui/fields/select';
import { menuRow, menuRowNote, menuRule } from '@/shared/ui/surfaces/menu-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { TaskAgentMark, useTaskAgentName, WorkAgentMark } from '@/widgets/work-monitor';

import { AgentsLink } from '../AgentsLink';
import { ChoicePopover } from './ChoicePopover';
import type { StartAccount } from './use-start-accounts';
import type { WorktreeForm } from './use-worktree-form';

const WIDTH = 460;
/** The model of the person's own settings, which Atlas does not name to Claude Code. */
const OWN_MODEL = '';
/** What the choices are drawn from while the versions cannot be read. */
const UNREAD: SavedRules = { versions: [], next: 1, folder: { kind: 'nothing' }, canBeUsedHere: true };
const NOT_READ = 'not-read';
const TERMINAL = 'terminal';
/** No account has such an id. */
const idOfAgent = (agent: AgentCommand) => `agent:${agent}`;
/** Claude Code where no list of accounts is known: Atlas then names none. */
const ANY: StartAccount = { id: 'any', name: null, canOpen: true, limits: [] };

/** Who works on the task: Claude Code on one of its accounts, with its model and rules, another agent of the person's, or nobody but them. */
export function AgentChoice({ form, onChosen }: { form: WorktreeForm; onChosen: () => void }) {
  const t = useTranslations('workStatus.startWork');
  const ofRules = useTranslations('ruleVersions');
  const nameOfAgent = useTaskAgentName();
  const { box, press, isMaking, savedRules, lostRules, edit } = form;
  const { accounts, opensOn } = form.startAccounts;
  const isMissing = form.lacksAgent;
  const isOnUsual = box.agent === USUAL_AGENT.command;
  const rows = accounts.length > 0 ? accounts : [ANY];
  const opens = accounts.length > 0 ? (accounts.find(({ id }) => id === (box.account ?? opensOn)) ?? null) : ANY;
  // Beside another agent the only account is told by whose it is.
  const isAlone = rows.length === 1 && form.otherAgents.length > 0;
  const accountOf = ({ id, name }: StartAccount) => (id === ANY.id || isAlone ? nameOfAgent(USUAL_AGENT.command) : (name ?? t('start.terminalAccount')));
  const offered = savedRules?.canBeUsedHere && savedRules.versions.length > 0 ? savedRules : lostRules ? UNREAD : null;
  const rules = press.does === 'create' && !box.opensTerminalOnly && isOnUsual ? offered : null;
  const picked = !isOnUsual ? [] : [
    form.lacksAccount ? t('start.chooseAccount') : accounts.length > 1 && opens ? accountOf(opens) : null,
    CLAUDE_MODELS.find(({ id }) => id === box.model)?.name ?? null,
    box.rules?.kind === 'version' ? ofRules('rules', { number: box.rules.number }) : null,
  ].filter((word) => word !== null);
  const says = box.opensTerminalOnly ? [t('terminalOnly')] : isMissing ? [t('start.setUp')] : [nameOfAgent(box.agent), ...picked];
  return (
    <ChoicePopover
      label={t('agent')}
      icon={box.opensTerminalOnly ? <SquareTerminal size={ICON_SIZE.lg} aria-hidden className="flex-none" /> : <TaskAgentMark program={box.agent} size="control" />}
      says={<><span className="flex-none">{says[0]}</span>{says.length > 1 ? <span className="truncate text-[color:var(--color-text-tertiary)]">{says.slice(1).join(' · ')}</span> : null}</>}
      title={says.join(', ')}
      testId="new-worktree-agent"
      width={WIDTH}
      isLocked={isMaking}
    >
      {(close) => {
        const choose = (id: string) => {
          if (id === TERMINAL) return edit({ opensTerminalOnly: true });
          const agent = form.otherAgents.find((one) => idOfAgent(one) === id) ?? USUAL_AGENT.command;
          nextAgentPreference.write(agent);
          edit({ opensTerminalOnly: false, agent, ...(agentOf(agent)?.taskPicksAccount ? { account: id === ANY.id || id === opensOn ? null : id } : null) });
        };
        return (
          <>
            {isMissing ? <div className="flex min-h-10 items-center justify-between gap-3 px-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">{t('agentMissing', { program: nameOfAgent(box.agent) })}<AgentsLink door="setUp" /></div> : null}
            <Agents
              rows={isMissing && isOnUsual ? [] : rows}
              others={form.otherAgents}
              chosen={box.opensTerminalOnly ? TERMINAL : isMissing ? null : isOnUsual ? (opens?.id ?? null) : idOfAgent(box.agent)}
              nameOf={accountOf}
              onChoose={choose}
              onPress={() => {
                close();
                onChosen();
              }}
            />
            {accounts.length > 1 ? <p className="px-2.5 pb-1.5 pt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('start.accountOnce')}</p> : null}
            {rules ? <ModelAndRules form={form} saved={rules} /> : null}
          </>
        );
      }}
    </ChoicePopover>
  );
}

function Agents({ rows, others, chosen, nameOf, onChoose, onPress }: { rows: readonly StartAccount[]; others: readonly AgentCommand[]; chosen: string | null; nameOf: (account: StartAccount) => string; onChoose: (id: string) => void; onPress: () => void }) {
  const t = useTranslations('workStatus.startWork');
  const nameOfAgent = useTaskAgentName();
  const ids = [...rows.filter(({ canOpen }) => canOpen).map(({ id }) => id), ...others.map(idOfAgent), TERMINAL];
  const group = useRovingRadioGroup<string | null>({ value: chosen, values: ids, onChange: (id) => id !== null && onChoose(id) });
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
  const checked = <Check size={ICON_SIZE.md} aria-hidden className="ml-auto text-[color:var(--color-text-secondary)]" />;
  return (
    <div {...group.groupProps} aria-label={t('agent')}>
      {rows.map((account) => (
        <button key={account.id} type="button" data-testid="new-worktree-account" data-account={account.id} {...(account.canOpen ? radio(account.id) : { role: 'radio', 'aria-checked': false, disabled: true })} className={menuRow('app', { className: 'min-h-10' })}>
          <WorkAgentMark tool={USUAL_AGENT.tool} size="control" />
          {/* The name is what a person chooses by, so the usage goes under it before it is cut. */}
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
            <span title={nameOf(account)} className="mr-auto max-w-full truncate">{nameOf(account)}</span>
            <span className="flex flex-none items-center gap-3">{account.limits.map((limit) => <PlanBar key={limit.window} limit={limit} />)}</span>
          </span>
          {account.id === chosen ? <Check size={ICON_SIZE.md} aria-hidden className="flex-none" /> : <span aria-hidden className="size-4 flex-none" />}
        </button>
      ))}
      {others.map((agent) => (
        <button key={agent} type="button" data-testid="new-worktree-other-agent" data-agent={agent} {...radio(idOfAgent(agent))} className={menuRow('app', { className: agentOf(agent)?.asksToTrustHooks ? 'min-h-12' : 'min-h-10' })}>
          <TaskAgentMark program={agent} size="control" />
          <span className="grid min-w-0">
            <span className="truncate">{nameOfAgent(agent)}</span>
            {agentOf(agent)?.asksToTrustHooks ? <span data-testid="new-worktree-hooks-note" className={menuRowNote('app')}>{t('start.hooksFirst')}</span> : null}
          </span>
          {chosen === idOfAgent(agent) ? checked : null}
        </button>
      ))}
      <button type="button" data-testid="new-worktree-terminal-only" {...radio(TERMINAL)} className={menuRow('app', { className: 'min-h-10' })}>
        <SquareTerminal aria-hidden />
        <span className="min-w-0 truncate">{t('terminalOnly')}</span>
        {chosen === TERMINAL ? checked : null}
      </button>
    </div>
  );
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

/** Which model this task runs on, and which rules it reads: the usual ones of that model until others are picked. */
function ModelAndRules({ form: { box, edit }, saved }: { form: WorktreeForm; saved: SavedRules }) {
  const t = useTranslations('ruleVersions');
  const lineId = useId();
  const optionsOf = useRulesOptions();
  const usual = usualRulesOf(saved, box.model);
  const lost = saved === UNREAD && box.rules?.kind !== 'folder' ? { value: NOT_READ, label: box.rules ? t('rules', { number: box.rules.number }) : t('damaged'), description: box.rules ? t('damaged') : undefined, disabled: true } : null;
  const missesUsual = box.model === null && box.rules === null && saved.versions.some(({ usualOf }) => usualOf.length > 0);
  return (
    <>
      <div role="separator" className={menuRule('app')} />
      <div className="grid grid-cols-2 gap-2 px-1.5 pt-1.5">
        <Select
          size="md"
          data-testid="new-worktree-model"
          ariaLabel={t('model')}
          value={box.model ?? OWN_MODEL}
          options={[{ value: OWN_MODEL, label: t('ownModel') }, ...CLAUDE_MODELS.map(({ id, name }) => ({ value: id, label: name }))]}
          onChange={(model) => edit({ model: model === OWN_MODEL ? null : model, rules: null })}
        />
        <Select
          size="md"
          data-testid="new-worktree-rules"
          ariaLabel={t('rulesOf')}
          ariaDescribedby={lineId}
          value={lost?.value ?? valueOfRules(box.rules ?? usual)}
          options={[...(lost ? [lost] : []), ...optionsOf(saved, usual)]}
          onChange={(value) => edit({ rules: rulesOfValue(value) })}
        />
      </div>
      <p id={lineId} data-testid="new-worktree-rules-note" className="break-keep px-2.5 pb-1.5 pt-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{t(missesUsual ? 'pickModel' : 'guards')}</p>
    </>
  );
}
