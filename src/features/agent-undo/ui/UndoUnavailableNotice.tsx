import { useTranslations } from 'use-intl';

import { undoReasonKey } from '../model/undo-reason';

/**
 * A snapshot that could not be taken: a chat turn without undo asks before each write unless `asksFirst`
 * is false, and an applied change (`applied`) says it cannot be taken back here.
 */
export function UndoUnavailableNotice({ reason, applied = false, asksFirst = true }: { reason: string; applied?: boolean; asksFirst?: boolean }) {
  const t = useTranslations('agentUndo');
  return <>{t(applied ? 'applyUnavailable' : asksFirst ? 'turnUnavailable' : 'talkUnavailable', { reason: t(undoReasonKey(reason)) })}</>;
}
