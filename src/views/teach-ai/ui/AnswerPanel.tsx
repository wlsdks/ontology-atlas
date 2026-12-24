import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, controlClass, Textarea } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';

import { STRONG_TITLE, TERTIARY } from './teach-parts';

const isField = (element: Element | null) => element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement;

/** Whether a person types in another field, which nothing that arrives may take the focus from. */
const typesElsewhere = (panel: HTMLElement) => isField(document.activeElement) && !panel.contains(document.activeElement);

export interface AnswerPanelProps {
  /** What the panel is about: the field takes the focus when it changes. */
  subject: string;
  title: string;
  placeholder: string;
  words: string;
  onWords: (words: string) => void;
  /** The name that signs in this folder, `null` before the first answer. */
  signs: string | null;
  /** The name typed for this answer; `null` while the usual one signs. */
  who: string | null;
  onWho: (who: string | null) => void;
  /** Nothing is written yet, so nobody signs. */
  unsigned?: boolean;
  /** Whether it was kept. */
  onKeep: (words: string, decidedBy: string) => Promise<boolean>;
  onDiffers?: (words: string, decidedBy: string) => Promise<boolean>;
  /** Nothing to keep while the words are these. */
  unchanged?: string;
  onCancel?: () => void;
  /** Between the title and the field. */
  children?: ReactNode;
  /** The panel's other presses, after those that keep. */
  more?: ReactNode;
  /** False until the page has settled: a returning page keeps its scroll. */
  mayScroll: RefObject<boolean>;
}

/** Where a person writes a rule, in its place on the page: a question's answer, a correction. */
export function AnswerPanel({
  subject, title, placeholder, words, onWords, signs, who, onWho, unsigned = false, onKeep, onDiffers, unchanged, onCancel, children, more, mayScroll,
}: AnswerPanelProps) {
  const t = useTranslations('teachAi');
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const [isKeeping, setIsKeeping] = useState(false);
  const asksName = !unsigned && (signs === null || who !== null);
  const decidedBy = (asksName ? who ?? '' : signs ?? '').trim();
  const canKeep = words.trim() !== '' && words !== unchanged && (unsigned || decidedBy !== '');

  useEffect(() => {
    const panel = box.current;
    const element = field.current;
    if (!panel || !element) return;
    if (!typesElsewhere(panel)) {
      element.focus({ preventScroll: true });
      element.setSelectionRange(element.value.length, element.value.length);
    }
    if (mayScroll.current) panel.scrollIntoView?.({ block: 'nearest' });
  }, [mayScroll, subject]);

  const act = async (keep: () => Promise<boolean>) => {
    if (isKeeping) return;
    setIsKeeping(true);
    try {
      await keep();
    } finally {
      setIsKeeping(false);
    }
  };
  const keep = () => {
    if (canKeep) void act(() => onKeep(words.trim(), decidedBy));
  };
  const differs = () => {
    if (decidedBy) void act(() => onDiffers!(t('ask.differs'), decidedBy));
    else name.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (isImeComposing(event)) return;
    if (event.key === 'Enter' && event.metaKey) {
      event.preventDefault();
      keep();
    } else if (event.key === 'Escape' && onCancel) {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <div
      ref={box}
      data-testid="teach-panel"
      onKeyDown={onKeyDown}
      className="flex min-w-0 max-w-2xl flex-col gap-3 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-4 py-3"
    >
      <h3 key={subject} className={cn(STRONG_TITLE, 'motion-swap-in break-words')}>{title}</h3>
      {children}
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          <Textarea ref={field} aria-label={title} rows={1} autoGrow value={words} onChange={(event) => onWords(event.target.value)} placeholder={placeholder} />
        </div>
        {asksName ? (
          <Input ref={name} aria-label={t('ask.who')} placeholder={t('ask.whoExample')} value={who ?? ''} onChange={(event) => onWho(event.target.value)} className="motion-swap-in w-48 flex-none" />
        ) : null}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button size="sm" disabled={!canKeep} onClick={keep} data-testid="teach-keep">{t('ask.keep')}</Button>
        {onDiffers ? <Button size="sm" variant="outline" onClick={differs}>{t('ask.differs')}</Button> : null}
        {more}
        {onCancel ? <Button size="sm" variant="ghost" onClick={onCancel}>{t('cancel')}</Button> : null}
        {asksName || unsigned ? null : (
          <span className={cn(TERTIARY, 'ml-auto flex min-w-0 items-center gap-2')}>
            <span className="min-w-0 truncate">{t('ask.decidedBy', { name: signs ?? '' })}</span>
            <button type="button" onClick={() => { onWho(''); }} className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong' }), '-my-2 flex-none')}>{t('ask.change')}</button>
          </span>
        )}
      </div>
    </div>
  );
}
