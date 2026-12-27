import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { Button, Dialog } from '@/shared/ui';

import { LeftCommands } from '../LeftCommands';
import type { LeaveSubject } from '../../model/use-leave-conversation';

/** Names what ends when the person moves to another conversation, in the pattern of `LeaveQuestion`. */
export function LeaveConversationQuestion({ subject, commands, onStay, onLeave }: {
  /** Null while nothing is asked. */
  subject: LeaveSubject | null;
  /** What its agent left running, where that is known by name. */
  commands: readonly string[];
  onStay: () => void;
  onLeave: () => void;
}) {
  const t = useTranslations('agentTalk.leaving');
  const titleId = useId();
  // Held while the dialog leaves, so its words do not change on the way out.
  const shown = useHeldValue(subject) ?? 'working';
  return (
    <Dialog open={subject !== null} onClose={onStay} role="alertdialog" labelledBy={titleId} size="sm" testId="talk-leave-question">
      <h2 id={titleId} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(shown === 'perhaps' || shown === 'finished' ? 'titlePerhaps' : 'title')}</h2>
      <p className="mt-3 text-body text-[color:var(--color-text-secondary)]">{t(shown)}</p>
      {shown === 'running' ? <LeftCommands commands={commands} className="mt-2" /> : null}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onStay}>{t('stay')}</Button>
        <Button variant={shown === 'finished' ? 'primary' : 'danger'} data-confirm-step onClick={onLeave}>{t(shown === 'finished' ? 'leaveFinished' : 'leave')}</Button>
      </div>
    </Dialog>
  );
}
