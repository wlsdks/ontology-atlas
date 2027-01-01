import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { CodeLineText } from '@/shared/ui/authored-text/code-line-text';
import { Button, IconButton, RowButton, Textarea } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { cn } from '@/shared/lib/cn';

import { quotedOf, type LineNote } from '../../../model/work/line-notes';
import { FOCUS_CLASS } from '../work-classes';

const MOST_ROWS = 8;
const WIDEST = 'max-w-[44rem]';

/** Where a note is written. Its words are kept however it is left. */
export function NoteField({ words, onWords, onKeep, onLeft }: { words: string; onWords: (words: string) => void; onKeep: () => void; /** The keyboard went elsewhere. */ onLeft: () => void }) {
  const t = useTranslations('workStatus.startWork.notes');
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const at = field.current!;
    at.focus({ preventScroll: true });
    at.setSelectionRange(at.value.length, at.value.length);
    at.closest('[data-note-field]')!.scrollIntoView({ block: 'nearest' });
  }, []);
  const onKeyDown = (event: KeyboardEvent) => {
    if (isImeComposing(event) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) onKeep();
  };
  return (
    <div data-note-field data-testid="line-note-field" onBlur={(event) => { if (document.hasFocus() && !event.currentTarget.contains(event.relatedTarget)) onLeft(); }} className={cn('git-fade-in flex items-end gap-2 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-canvas)] py-1.25 pl-2.25 pr-1.25', WIDEST)}>
      <Textarea ref={field} frame="bare" rows={1} autoGrow maxRows={MOST_ROWS} aria-label={t('label')} placeholder={t('placeholder')} value={words} onChange={(event) => onWords(event.target.value)} onKeyDown={onKeyDown} className="min-w-0 flex-1 py-1" />
      <Button size="xs" variant="fill" className="flex-none" onClick={onKeep}>{t('keepButton')}</Button>
    </div>
  );
}

/** A note as it stands under its line; a press writes it anew. */
export function KeptNote({ note, onEdit, onRemove }: { note: LineNote; onEdit: () => void; onRemove: () => void }) {
  const t = useTranslations('workStatus.startWork.notes');
  const removeByKey = (event: KeyboardEvent) => {
    if (event.key !== 'Backspace' && event.key !== 'Delete') return;
    event.preventDefault();
    event.stopPropagation();
    onRemove();
  };
  return (
    <div data-testid="line-note" className="group/note flex items-start gap-1 not-first:mt-1">
      <RowButton onClick={onEdit} onKeyDown={removeByKey} className={cn('w-auto min-w-0 flex-col items-start rounded-card bg-[color:var(--color-overlay-3)] px-2.5 py-1.5 text-body leading-body break-keep wrap-anywhere text-[color:var(--color-text-primary)]', WIDEST, FOCUS_CLASS)}>
        <span className="whitespace-pre-wrap">{note.words}</span>
        {note.isChanged ? (
          <>
            <span className="mt-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('changed')}</span>
            <span className="mt-0.5 whitespace-pre-wrap font-terminal text-code leading-code text-[color:var(--color-text-secondary)] [font-variant-ligatures:none]">{quotedOf(note.lines).map((line, index) => <span key={index} className="block"><CodeLineText line={line} /></span>)}</span>
          </>
        ) : null}
      </RowButton>
      <IconButton size="sm" label={t('remove')} hoverInk="strong" onClick={onRemove} className={cn('mt-0.5 flex-none opacity-0 focus-visible:opacity-100 group-hover/note:opacity-100 group-focus-within/note:opacity-100', FOCUS_CLASS)}><Trash2 aria-hidden size={ICON_SIZE.sm} /></IconButton>
    </div>
  );
}
