import { PenLine } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { ProposedEdit, RecheckEdit } from '@/features/library-rounds';
import { Button, Textarea } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { OwnWordsDraft } from '../../../model/own-words';
import { ANSWER_NOTE } from '../answer-note';

/** Accepts the words drawn in the document, or says why a second agent would not. */
export function AcceptCorrection({ edits, note, isBusy, isWaiting, onAccept }: { edits: readonly RecheckEdit[]; note: string; isBusy: boolean; isWaiting: boolean; onAccept: () => void }) {
  const t = useTranslations('changeBriefing.review.correction');
  const saving = useTranslations('settings.projectForm.actions')('saving');
  const withheld = edits.find(({ check }) => check === 'doubted') ?? edits.find(({ check }) => check === 'unchecked');
  if (withheld) return <div data-testid="review-doubt" data-check={withheld.check} className="min-w-0">
    {edits.length > 1 ? <p className="mb-1 line-clamp-2 text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">“{withheld.replacement || withheld.passage}”</p> : null}
    {withheld.doubt ? <Doubt text={withheld.doubt} /> : <p className="text-body text-[color:var(--color-text-primary)] [word-break:keep-all]">{t('unchecked')}</p>}
  </div>;
  return <div className="min-w-0">
    <Button variant="outline" size="md" data-testid="review-accept" className="w-full gap-2" busy={isBusy} busyLabel={saving} waiting={isWaiting} onClick={onAccept}><PenLine size={ICON_SIZE.md} aria-hidden />{t('accept', { count: edits.length })}</Button>
    <p className={ANSWER_NOTE}>{note}</p>
  </div>;
}

/** Its first sentence names the case, the rest where to see it. */
function Doubt({ text }: { text: string }) {
  const [lead = text] = /^.*?[.!?。！？](?=\s|$)/s.exec(text) ?? [];
  const rest = text.slice(lead.length).trim();
  return <p className="text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere] [word-break:keep-all]">
    <span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{lead}</span>{rest === '' ? null : ` ${rest}`}
  </p>;
}

/** The proposed words as the person would have them. */
export function OwnWords({ draft, note, onDraft, isBusy, isWaiting, onSave, onClose }: {
  draft: OwnWordsDraft;
  note: string;
  onDraft: (draft: OwnWordsDraft) => void;
  isBusy: boolean;
  isWaiting: boolean;
  onSave: (edits: ProposedEdit[]) => void;
  /** What was typed stays for the next press. */
  onClose: () => void;
}) {
  const t = useTranslations('changeBriefing.review.correction');
  const saving = useTranslations('settings.projectForm.actions')('saving');
  const { edits, words } = draft;
  const write = (at: number, text: string) => onDraft({ edits, words: words.map((each, index) => (index === at ? text : each)) });
  return <div data-testid="review-own-words" className="max-w-190 space-y-3">
    {edits.map(({ passage }, at) => <div key={passage} className="space-y-1.5">
      <p className="line-clamp-3 text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{t('now', { passage })}</p>
      <Textarea aria-label={t('field')} rows={3} value={words[at]} onChange={(event) => write(at, event.target.value)} />
    </div>)}
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button variant="primary" size="sm" data-testid="review-own-save" busy={isBusy} busyLabel={saving} waiting={isWaiting} disabled={words.some((each) => each.trim() === '')} onClick={() => onSave(edits.map(({ passage }, at) => ({ passage, replacement: words[at]!.trim() })))}>{t('save')}</Button>
      <Button variant="outline" size="sm" data-testid="review-own-close" onClick={onClose}>{t('close')}</Button>
      <p className="min-w-0 text-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{note}</p>
    </div>
  </div>;
}
