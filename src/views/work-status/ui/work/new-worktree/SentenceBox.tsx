import type { RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { TaskAgentMark, useTaskAgentName } from '@/widgets/work-monitor';

import { PlaceChoice } from '../start-place';
import { useSecondsSince } from '../use-seconds-since';
import { AgentChoice } from './agent/AgentChoice';
import type { AgentInstalls } from './agent/use-agent-install';
import { BranchChoice } from './BranchChoice';
import { RequestField } from './RequestField';
import type { WorktreeForm } from './use-worktree-form';

const PRESS_KEY = { create: 'create', startHere: 'startHere', openTerminal: 'openTerminal', openTask: 'openIt', showOutside: 'showIt' } as const;

export interface SentenceBoxProps {
  form: WorktreeForm;
  installs: AgentInstalls;
  /** The terminal of the project's folder stands under the form. */
  isOverTerminal: boolean;
  field: RefObject<HTMLTextAreaElement | null>;
  /** The start before this one failed. */
  isAgain: boolean;
  /** Since when it is made, while it is. */
  makingSinceMs: number | null;
  uncommittedOf?: (folder: string) => number | null;
  onPress: () => void;
  nowMs: number;
}

/** What the agent should do, and at its foot who does it, on which branch, where, and the press that starts it. */
export function SentenceBox({ form, installs, isOverTerminal, field, isAgain, makingSinceMs, uncommittedOf, onPress, nowMs }: SentenceBoxProps) {
  const t = useTranslations('workStatus.startWork');
  const nameOfAgent = useTaskAgentName();
  const { box, press, isMaking, isWordless, canPress, place, edit } = form;
  const seconds = useSecondsSince(makingSinceMs);
  const isOff = form.unusable !== undefined;
  const writeOn = () => field.current?.focus({ preventScroll: true });
  const leadsThere = press.does === 'openTask' || press.does === 'showOutside';
  const showsPlace = place !== null && press.does === 'create' && !box.opensTerminalOnly;
  return (
    <div className={cn('rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)] transition-colors', isOff ? 'opacity-55' : 'has-[textarea:focus]:border-[color:var(--color-indigo-focus-ring)]', isMaking && 'opacity-55')}>
      <RequestField
        field={field}
        text={box.text}
        isLocked={isMaking || isOff}
        isUnread={box.opensTerminalOnly}
        onWrite={(text) => edit({ text })}
        onEnter={() => {
          if (!isWordless && canPress && !isMaking) onPress();
        }}
      />
      <div className="flex items-end gap-2 p-2">
        {isOff ? <span className="flex-1" /> : place === null ? (
          // Who takes the words stands there before a project is chosen; what else can be chosen depends on the project.
          <span data-testid="work-box-agent" className="flex h-9 min-w-0 flex-1 items-center gap-1.5 px-2.5 text-body leading-body text-[color:var(--color-text-secondary)]"><TaskAgentMark program={box.agent} size="control" />{nameOfAgent(box.agent)}</span>
        ) : (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {leadsThere ? null : <AgentChoice form={form} installs={installs} isOverTerminal={isOverTerminal} onChosen={writeOn} />}
            <BranchChoice form={form} uncommittedOf={uncommittedOf} onChosen={writeOn} nowMs={nowMs} />
            {showsPlace ? <PlaceChoice project={place} value={box.place} onChange={(chosen) => edit({ place: chosen })} /> : null}
          </div>
        )}
        <Button
          size="md"
          variant="primary"
          data-testid="work-box-start"
          className="h-9 flex-none tabular-nums"
          busy={isMaking}
          busyLabel={t('makingFor', { seconds })}
          disabled={!canPress}
          aria-keyshortcuts={isWordless ? undefined : 'Enter'}
          onClick={onPress}
        >
          {isAgain && press.does === 'create' ? t('createAgain') : t(PRESS_KEY[press.does])}
        </Button>
      </div>
    </div>
  );
}
