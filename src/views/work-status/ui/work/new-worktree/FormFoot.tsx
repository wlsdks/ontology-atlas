import { useId } from 'react';
import { SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { CLAUDE_MODELS } from '@/features/agent-talk';
import { rulesOfValue, useRulesOptions, usualRulesOf, valueOfRules } from '@/features/rule-versions';
import type { SavedRules } from '@/shared/contract/new-tasks';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { KeyMark } from '@/shared/ui/controls/key-mark';
import { Select } from '@/shared/ui/fields/select';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { textWithoutAgent } from '../../../model/work/start-press';
import { AgentMark } from '../AgentMark';
import { AgentsLink } from '../AgentsLink';
import { useSecondsSince } from '../use-seconds-since';
import type { WorktreeForm } from './use-worktree-form';

/** The model of the person's own settings, which Atlas does not name to Claude Code. */
const OWN_MODEL = '';

const PRESS_KEY = { create: 'create', startHere: 'startHere', openTerminal: 'openTerminal', openTask: 'openIt', showOutside: 'showIt' } as const;

export interface FormFootProps {
  form: WorktreeForm;
  /** The start before this one failed. */
  isAgain: boolean;
  makingSinceMs: number | null;
  /** The keys go on to the request once the menu is closed. */
  onAgentChosen: () => void;
  onPress: () => void;
}

/** Who works in the worktree, one line about what the press does, and the press. */
export function FormFoot({ form, isAgain, makingSinceMs, onAgentChosen, onPress }: FormFootProps) {
  const t = useTranslations('workStatus.startWork');
  const tool = useTranslations('workStatus.tool');
  const { box, press, isWordless, isMaking, canPress, savedRules, edit } = form;
  const leadsThere = press.does === 'openTask' || press.does === 'showOutside';
  const seconds = useSecondsSince(makingSinceMs);
  const lineId = useId();
  const choices = press.does === 'create' && !box.opensTerminalOnly && savedRules?.canBeUsedHere && savedRules.versions.length > 0 ? savedRules : null;
  const word = isAgain && press.does === 'create' ? t('createAgain') : t(PRESS_KEY[press.does]);
  const row = (
    <div className={cn('flex min-h-10 items-center', choices ? 'gap-2' : 'mt-6 gap-4')}>
      {leadsThere ? null : (
        <Select
          size="lg"
          className="flex-none [&_button]:font-[var(--font-weight-signature)]"
          icon={box.opensTerminalOnly ? <SquareTerminal size={ICON_SIZE.lg} aria-hidden className="flex-none" /> : <AgentMark tool="claudeCode" size="control" />}
          ariaLabel={t('agent')}
          data-testid="new-worktree-agent"
          disabled={isMaking}
          value={box.opensTerminalOnly ? 'terminal' : 'claudeCode'}
          options={[{ value: 'claudeCode', label: tool('claudeCode') }, { value: 'terminal', label: t('terminalOnly') }]}
          onChange={(who) => {
            onAgentChosen();
            edit({ opensTerminalOnly: who === 'terminal' });
          }}
        />
      )}
      {choices ? <RulesChoice form={form} saved={choices} describedBy={lineId} /> : <Note form={form} isMaking={makingSinceMs !== null} />}
      <Button
        size="md"
        variant={isWordless ? 'outline' : 'primary'}
        data-testid="work-box-start"
        className="flex-none tabular-nums"
        busy={isMaking}
        busyLabel={t('makingFor', { seconds })}
        disabled={!canPress}
        aria-keyshortcuts={isWordless ? undefined : 'Enter'}
        onClick={onPress}
      >
        {word}
        {isWordless || !canPress ? null : <KeyMark>⏎</KeyMark>}
      </Button>
    </div>
  );
  if (!choices) return row;
  return (
    <div className="mt-6">
      {row}
      <LineBelow id={lineId} form={form} isMaking={makingSinceMs !== null} />
    </div>
  );
}

/** Which model this task runs on, and which rules it reads: the usual ones of that model until others are picked. */
function RulesChoice({ form: { box, isMaking, edit }, saved, describedBy }: { form: WorktreeForm; saved: SavedRules; describedBy: string }) {
  const t = useTranslations('ruleVersions');
  const optionsOf = useRulesOptions();
  const usual = usualRulesOf(saved, box.model);
  return (
    <>
      <Select
        size="lg"
        className="min-w-0 max-w-44"
        data-testid="new-worktree-model"
        ariaLabel={t('model')}
        disabled={isMaking}
        value={box.model ?? OWN_MODEL}
        options={[{ value: OWN_MODEL, label: t('ownModel') }, ...CLAUDE_MODELS.map(({ id, name }) => ({ value: id, label: name }))]}
        onChange={(model) => edit({ model: model === OWN_MODEL ? null : model, rules: null })}
      />
      <Select
        size="lg"
        className="flex-none"
        data-testid="new-worktree-rules"
        ariaLabel={t('rulesOf')}
        ariaDescribedby={describedBy}
        disabled={isMaking}
        value={valueOfRules(box.rules ?? usual)}
        options={optionsOf(saved, usual)}
        onChange={(value) => edit({ rules: rulesOfValue(value) })}
      />
      <span className="flex-1" />
    </>
  );
}

/** Under a row that the choices fill: the note, or what no version changes. */
function LineBelow({ id, form, isMaking }: { id: string; form: WorktreeForm; isMaking: boolean }) {
  const t = useTranslations('ruleVersions');
  const { says, lacksAgent } = useNote(form, isMaking);
  return (
    <div className={cn('mt-3 flex min-h-6 min-w-0 items-center gap-2.5 break-keep text-body leading-body', says === null ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-secondary)]')}>
      <p id={id} data-testid="new-worktree-note">{says ?? t('guards')}</p>
      {lacksAgent ? <AgentsLink door="setUp" /> : null}
    </div>
  );
}

function Note({ form, isMaking }: { form: WorktreeForm; isMaking: boolean }) {
  const { says, lacksAgent } = useNote(form, isMaking);
  return (
    <div className="flex min-w-0 flex-1 items-center justify-end gap-2.5 break-keep text-right text-body leading-body text-[color:var(--color-text-secondary)]">
      <p data-testid="new-worktree-note">{says}</p>
      {lacksAgent ? <AgentsLink door="setUp" /> : null}
    </div>
  );
}

/** One line at most: what blocks first, then what becomes of the text, then what the branch lacks. */
function useNote(form: WorktreeForm, isMaking: boolean): { says: string | null; lacksAgent: boolean } {
  const t = useTranslations('workStatus.startWork');
  const { box, press, chosen, isEmpty, place, projects, hasNoCommit, would } = form;
  const unread = isEmpty ? null : textWithoutAgent(chosen === null && box.branch === null, box.opensTerminalOnly);
  const lacksAgent = !box.opensTerminalOnly && would?.agentMissing === true && press.does !== 'openTask' && press.does !== 'showOutside';
  const says = () => {
    if (isMaking) return t('keepsMaking');
    if (projects && place === null) return t('pickProject');
    if (hasNoCommit) return t('noCommitYet');
    if (lacksAgent) return t('agentMissing');
    if (press.does === 'openTask') return isEmpty ? null : t('openItNote');
    if (press.does === 'showOutside') return isEmpty ? null : t('showItNote');
    if (unread !== null) return t(unread === 'names' ? 'terminalNames' : 'terminalTitles');
    if ((chosen?.apart?.behind ?? 0) > 0) return t('behindNote');
    return form.isWordless && form.canPress ? t('opensEmpty') : null;
  };
  return { says: says(), lacksAgent: lacksAgent && !isMaking };
}
