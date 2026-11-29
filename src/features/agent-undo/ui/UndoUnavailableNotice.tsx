import { useTranslations } from 'use-intl';

import { undoReasonKey } from '../model/undo-reason';

/**
 * A snapshot that could not be taken: a chat turn without undo asks before each write, and an
 * applied change (`applied`) says it cannot be taken back here.
 */
export function UndoUnavailableNotice({ reason, applied = false }: { reason: string; applied?: boolean }) {
  const t = useTranslations('agentUndo');
  return <>{t(applied ? 'applyUnavailable' : 'turnUnavailable', { reason: t(undoReasonKey(reason)) })}</>;
}
