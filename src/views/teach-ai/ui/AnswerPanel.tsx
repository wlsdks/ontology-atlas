import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, controlClass, Textarea } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';

import { holdsFocus, KeepFailure, TERTIARY } from './teach-parts';

export interface AnswerPanelProps {
  /** What the panel is about. */
  subject: string;
  /** A person opened the panel, so its field takes the focus from whatever has it; else only from nothing. */
  takesFocus?: boolean;
  /** An answer that settled nothing. */
  refused?: string;
  /** Its keep is the page's one filled press. */
  leads: boolean;
  title: string;
  /** The place names the panel already: the title is the field's name alone. */
  isTitled?: boolean;
  placeholder: string;
  words: string;
  onWords: (words: string) => void;
  /** The name that signs in this folder, `null` before the first answer. */
  signs: string | null;
  /** The name typed here while no name signs yet; another panel has its own. */
  who: string;
  onWho: (who: string) => void;
  /** `null` once it was kept, else why not. */
  onKeep: (words: string, decidedBy: string) => Promise<string | null>;
  /** `words` say that it differs each time, and then what was `typed`. */
  onDiffers?: (words: string, decidedBy: string, typed: string) => Promise<string | null>;
  /** What is kept already: other words, or another name, are something to keep. */
  standing?: { words: string; decidedBy: string };
  onCancel?: () => void;
  /** Between the title and the field. */
  children?: ReactNode;
  /** The panel's other presses, after those that keep. */
  more?: ReactNode;
}

/** Where a person writes a rule, in its place on the page: a question's answer, a correction. */
export function AnswerPanel({
  subject, takesFocus = false, refused, leads, title, isTitled = true, placeholder, words, onWords, signs, who, onWho, onKeep, onDiffers, standing, onCancel, children, more,
}: AnswerPanelProps) {
  const t = useTranslations('teachAi');
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const [isKeeping, setIsKeeping] = useState(false);
  const [failure, setFailure] = useState<{ subject: string; why: string } | null>(null);
  // Another name for this answer alone. It ends with the panel, so the usual one signs the next.
  const [other, setOther] = useState<{ subject: string; name: string } | null>(null);
  const named = signs !== null && other?.subject === subject ? other.name : null;
  const change = useRef<HTMLButtonElement>(null);
  const asksName = signs === null || named !== null;
  const decidedBy = (named ?? signs ?? who).trim();
  const isNew = !standing || words !== standing.words || (named !== null && decidedBy !== standing.decidedBy);
  const canKeep = words.trim() !== '' && isNew && decidedBy !== '';
  const focus = useFocusIntent();
  const keepName = () => {
    setOther(null);
    focus.focus(change, { preventScroll: true });
  };

  useEffect(() => {
    const element = field.current;
    const active = document.activeElement;
    // The letter itself holds the focus only until something in it can be typed in.
    const isInLetter = active?.matches('[data-letter]') && active.contains(element);
    if (!element || !(takesFocus || isInLetter || box.current?.contains(active) || !holdsFocus())) return;
    element.focus({ preventScroll: true });
    // An answer that settled nothing is there to be replaced: the next words may not run on from it.
    if (element.value === refused) element.select();
    else element.setSelectionRange(element.value.length, element.value.length);
  }, [subject, takesFocus, refused]);

  const act = async (keep: () => Promise<string | null>) => {
    if (isKeeping) return;
    setIsKeeping(true);
    setFailure(null);
    try {
      const why = await keep();
      if (why !== null) setFailure({ subject, why });
    } finally {
      setIsKeeping(false);
    }
  };
  const keep = () => {
    if (!canKeep) return;
    // Typed by hand it is the same rule as pressed.
    if (onDiffers && words !== standing?.words && words.trim().startsWith(t('ask.differs'))) differs();
    else void act(() => onKeep(words.trim(), decidedBy));
  };
  const differs = () => {
    if (!decidedBy) {
      name.current?.focus();
      return;
    }
    const sentence = t('ask.differs');
    const typed = words.trim();
    const adds = typed !== '' && typed !== standing?.words.trim();
    const said = !adds ? sentence : typed.startsWith(sentence) ? typed : `${sentence}\n${typed}`;
    void act(() => onDiffers!(said, decidedBy, typed));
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

  const cancel = onCancel ? <Button size="sm" variant="ghost" onClick={onCancel}>{t('cancel')}</Button> : null;
  const nameField = (
    <Input
      ref={name}
      autoFocus={named !== null}
      aria-label={t('ask.who')}
      placeholder={named === null ? t('ask.whoExample') : undefined}
      value={named ?? who}
      onFocus={(event) => named !== null && event.target.select()}
      onChange={(event) => (named === null ? onWho(event.target.value) : setOther({ subject, name: event.target.value }))}
      onKeyDown={(event) => {
        if (named === null || event.key !== 'Escape' || isImeComposing(event)) return;
        event.preventDefault();
        event.stopPropagation();
        keepName();
      }}
      className="w-48 flex-none"
    />
  );
  const link = controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong' });
  return (
    <div ref={box} data-testid="teach-panel" onKeyDown={onKeyDown} className="flex min-w-0 flex-col">
      {isTitled ? <h4 key={subject} className="motion-swap-in break-words pb-2.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h4> : null}
      {children}
      <Textarea ref={field} size={isTitled ? 'lg' : 'md'} aria-label={title} rows={1} autoGrow value={words} onChange={(event) => onWords(event.target.value)} placeholder={placeholder} />
      {asksName ? (
        <div className="motion-swap-in flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pt-2">
          {named === null ? null : <span aria-hidden className={TERTIARY}>{t('ask.who')}</span>}
          {nameField}
          {named === null ? null : <button type="button" onClick={keepName} className={cn(link, 'min-w-0 truncate')}>{t('ask.keepName', { name: signs! })}</button>}
        </div>
      ) : null}
      {failure?.subject === subject ? <div className="pt-3"><KeepFailure why={failure.why} /></div> : null}
      <div className="flex min-w-0 flex-wrap items-center gap-2 pt-3">
        <Button size="sm" variant={leads ? 'primary' : 'outline'} disabled={!canKeep} onClick={keep} data-testid="teach-keep">{t('ask.keep')}</Button>
        {isTitled ? null : cancel}
        {onDiffers ? <Button size="sm" variant="outline" onClick={differs}>{t('ask.differs')}</Button> : null}
        {more}
        {isTitled ? cancel : null}
        {signs !== null && named === null ? (
          <p className={cn(TERTIARY, 'flex min-w-0 items-center gap-2', isTitled && 'ml-auto')}>
            <span className="min-w-0 truncate">{t('ask.decidedBy', { name: signs })}</span>
            <button ref={change} type="button" onClick={() => setOther({ subject, name: signs })} className={cn(link, 'flex-none')} data-testid="teach-change-name">{t('ask.change')}</button>
          </p>
        ) : null}
      </div>
    </div>
  );
}
