import { SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';
import { KeyMark } from '@/shared/ui/controls/key-mark';
import { Select } from '@/shared/ui/fields/select';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { textWithoutAgent } from '../../../model/work/start-press';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { AgentsLink } from '../AgentsLink';
import { useSecondsSince } from '../use-seconds-since';
import type { WorktreeForm } from './use-worktree-form';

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
  const { box, press, isWordless, isMaking, canPress, edit } = form;
  const leadsThere = press.does === 'openTask' || press.does === 'showOutside';
  const seconds = useSecondsSince(makingSinceMs);
  const word = isAgain && press.does === 'create' ? t('createAgain') : t(PRESS_KEY[press.does]);
  return (
    <div className="mt-6 flex min-h-10 items-center gap-4">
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
      <Note form={form} isMaking={makingSinceMs !== null} />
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
}

/** One line at most: what blocks first, then what becomes of the text, then what the branch lacks. */
function Note({ form, isMaking }: { form: WorktreeForm; isMaking: boolean }) {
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
  return (
    <div className="flex min-w-0 flex-1 items-center justify-end gap-2.5 break-keep text-right text-body leading-body text-[color:var(--color-text-secondary)]">
      <p data-testid="new-worktree-note">{says()}</p>
      {lacksAgent && !isMaking ? <AgentsLink door="setUp" /> : null}
    </div>
  );
}
