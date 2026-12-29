import { useTranslations } from 'use-intl';

import type { AnswerTurn } from './answer-turns';

const HELD_BACK = { edited: 'refused', unsaved: 'refusedUnsaved', laterWrite: 'refusedLaterWrite', letterCase: 'refusedLetterCase' } as const;

/** Why an answer's undo stopped, in the undo list's own words; `null` where the screen says the rest itself. */
export function useUndoStopWords(): (undo: AnswerTurn['undo']) => string | null {
  const t = useTranslations('agentUndo');
  return (undo) => {
    if (typeof undo !== 'object') return null;
    if ('refused' in undo && undo.file !== null) return t(HELD_BACK[undo.refused], { paths: undo.file });
    return 'failed' in undo && undo.failed === 'turn-running' && !undo.some ? t('failed', { reason: t('reason.turnRunning') }) : null;
  };
}
