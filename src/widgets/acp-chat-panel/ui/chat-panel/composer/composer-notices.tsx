import { Square } from 'lucide-react';

import { Chip, Disclosure } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { LeftCommands } from '../../LeftCommands';
import { BUILD_STEPS, type TurnActivity, type TurnWrites } from '../../turn-activity';
import type { ChatT, SessionState } from '../chat-panel-props';

export function SeatedDetailDisclosure({ t, detail }: { t: ChatT; detail: string }) {
  return (
    <Disclosure
      className="mb-2"
      summaryTestId="acp-chat-seated-detail"
      summary={t('seatedDetail', { lines: detail.split('\n').filter((line) => line.trim()).length })}
    >
      <p
        data-testid="acp-chat-seated-detail-text"
        className="mt-1.5 whitespace-pre-wrap break-words font-mono text-caption leading-caption text-[color:var(--color-text-quaternary)]"
      >
        {detail}
      </p>
    </Disclosure>
  );
}

export function TurnSilentNotice({ t, minutes }: { t: ChatT; minutes: number }) {
  return (
    <p
      data-testid="acp-chat-turn-silent"
      role="status"
      className="mt-2 text-label leading-prose text-[color:var(--color-text-tertiary)]"
    >
      <span className="text-[color:var(--color-text-secondary)]">
        {t('turnSilent', { minutes })}
      </span>{' '}
      {t('turnSilentHint')}
    </p>
  );
}

export function KeepsAskingLine({ t }: { t: ChatT }) {
  return (
    <p data-testid="acp-chat-keeps-asking" role="status" className="mt-2 text-label leading-prose text-[color:var(--color-text-tertiary)]">
      {t('talk.keepsAsking')}
    </p>
  );
}

/** A command goes on though the conversation rests. It ends only with its agent, which the Stop starts again. */
export function CommandLeftLine({ t, commands, onStop }: { t: ChatT; commands: readonly string[]; onStop: () => void }) {
  return (
    <div data-testid="acp-command-left" className="mt-2 flex min-w-0 items-center gap-2">
      <span role="status" className="flex min-w-0 flex-1 items-center gap-2">
        <span className="shrink-0 text-label leading-label text-[color:var(--color-text-secondary)]">{t('commandLeft')}</span>
        <span className="grid min-w-0"><LeftCommands commands={commands} /></span>
      </span>
      <Chip size="md" tone="secondary" data-testid="acp-command-left-stop" onClick={onStop} className="shrink-0">
        <Square size={ICON_SIZE.sm} aria-hidden />
        {t('stop')}
      </Chip>
    </div>
  );
}

const BUILD_STEP_NAMES = ['read', 'concepts', 'relations', 'finish'] as const;

function writtenLine(t: ChatT, { concepts, relations }: TurnWrites): string | null {
  if (concepts > 0 && relations > 0) return t('work.wrote.both', { concepts, relations });
  if (concepts > 0) return t('work.wrote.concepts', { concepts });
  if (relations > 0) return t('work.wrote.relations', { relations });
  return null;
}

/**
 * How far a turn with countable progress has come, and what it has written so far. A first map's
 * step outranks the plan the agent reports; a turn with neither draws nothing.
 */
export function TurnProgressLine({ t, activity, plan }: {
  t: ChatT;
  activity: Pick<TurnActivity, 'buildStep' | 'written'> | null;
  plan: SessionState['reportedPlan'];
}) {
  const buildStep = activity?.buildStep;
  if (!buildStep && !plan) return null;
  const wrote = activity ? writtenLine(t, activity.written) : null;
  return (
    <p
      data-testid="acp-turn-progress"
      data-build-step={buildStep}
      className="mt-2 flex flex-wrap items-baseline gap-x-3 text-label leading-label text-[color:var(--color-text-secondary)]"
    >
      {buildStep ? (
        <span className="min-w-0 truncate">
          {t('work.buildStep.line', { step: buildStep, total: BUILD_STEPS, name: t(`work.buildStep.${BUILD_STEP_NAMES[buildStep - 1]}`) })}
        </span>
      ) : plan ? (
        // The sentence ends with what the count does not mean, so it wraps rather than losing that.
        <span className="min-w-0">
          {t('reportedPlan.tasks', { done: plan.done, total: plan.total })}
          {plan.replanned ? ` ${t('reportedPlan.replanned', { total: plan.total })}` : ''}
        </span>
      ) : null}
      {wrote ? <span className="ml-auto shrink-0 tabular-nums text-[color:var(--color-text-tertiary)]">{wrote}</span> : null}
    </p>
  );
}
