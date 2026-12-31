import { useState } from 'react';
import { PenLine } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { ProposedEdit, RecheckEdit } from '@/features/library-rounds';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { Button, Textarea } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { ANSWER_NOTE } from '../answer-note';

/** Accepts the words drawn in the document, or says why a second agent would not. */
export function AcceptCorrection({ edits, isBusy, isWaiting, onAccept }: { edits: readonly RecheckEdit[]; isBusy: boolean; isWaiting: boolean; onAccept: () => void }) {
  const t = useTranslations('changeBriefing.review.correction');
  const saving = useTranslations('settings.projectForm.actions')('saving');
  const doubted = edits.find(({ check }) => check !== 'holds');
  if (doubted) return <div data-testid="review-doubt" data-check={doubted.check} className="min-w-0">
    <p className="text-body text-[color:var(--color-text-primary)] [word-break:keep-all]">{t(doubted.check === 'doubted' ? 'doubted' : 'unchecked')}</p>
    {doubted.doubt ? <p className="mt-1 text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere] [word-break:keep-all]">{doubted.doubt}</p> : null}
  </div>;
  return <div className="min-w-0">
    <Button variant="outline" size="md" data-testid="review-accept" className="w-full gap-2" busy={isBusy} busyLabel={saving} waiting={isWaiting} onClick={onAccept}><PenLine size={ICON_SIZE.md} aria-hidden />{t('accept')}</Button>
    <p className={ANSWER_NOTE}>{t('acceptNote')}</p>
  </div>;
}

/** The proposed words as the person would have them; what was typed stays while they look elsewhere. */
export function OwnWords({ edits, memoryKey, isBusy, isWaiting, onSave }: {
  edits: readonly ProposedEdit[];
  memoryKey: string;
  isBusy: boolean;
  isWaiting: boolean;
  onSave: (edits: ProposedEdit[]) => void;
}) {
  const t = useTranslations('changeBriefing.review.correction');
  const saving = useTranslations('settings.projectForm.actions')('saving');
  const [kept, setKept] = useArrivalMemory<readonly string[]>(memoryKey, edits.map(({ replacement }) => replacement));
  const [words, setWords] = useState(kept);
  const write = (at: number, text: string) => {
    const next = words.map((each, index) => (index === at ? text : each));
    setWords(next);
    setKept(next);
  };
  return <div data-testid="review-own-words" className="max-w-190 space-y-3">
    {edits.map(({ passage }, at) => <div key={passage} className="space-y-1.5">
      <p className="line-clamp-3 text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{t('now', { passage })}</p>
      <Textarea aria-label={t('field')} rows={3} value={words[at]} onChange={(event) => write(at, event.target.value)} />
    </div>)}
    <Button variant="primary" size="sm" data-testid="review-own-save" busy={isBusy} busyLabel={saving} waiting={isWaiting} disabled={words.some((each) => each.trim() === '')} onClick={() => onSave(edits.map(({ passage }, at) => ({ passage, replacement: words[at]!.trim() })))}>{t('save')}</Button>
  </div>;
}
