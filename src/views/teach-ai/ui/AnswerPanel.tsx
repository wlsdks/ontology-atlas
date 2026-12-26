import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { holdsCommandKey } from '@/shared/lib/keyboard/command-key';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, controlClass, Textarea } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';

import type { SaidBy } from '../model/teach-folder';
import { holdsFocus, KeepFailure, TERTIARY } from './teach-parts';

/** The person's own name, which signs what they keep in this folder. */
export interface Signing {
  /** `null` before the first answer. */
  signs: string | null;
  /** The name as typed meanwhile, the same in every panel. */
  who: string;
  onWho: (who: string) => void;
  /** Signs with `name` from now on. */
  onSign: (name: string) => void;
}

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
  /** Who decided this answer, when it was not the person; it goes and comes back with the words. */
  named: string | null;
  onNamed: (name: string | null) => void;
  signing: Signing;
  /** `null` once it was kept, else why not. */
  onKeep: (words: string, by: SaidBy) => Promise<string | null>;
  /** `words` say that it differs each time, and then what was `typed`. */
  onDiffers?: (words: string, by: SaidBy, typed: string) => Promise<string | null>;
  /** What is kept already: other words, or another name, are something to keep. */
  standing?: { words: string; decidedBy: string };
  onCancel?: () => void;
  /** Between the title and the field. */
  children?: ReactNode;
  /** The panel's other presses, after those that keep. */
  more?: ReactNode;
}

const NAME_FIELD = 'w-48 min-w-20 shrink';

/** Where a person writes a rule, in its place on the page: a question's answer, a correction. */
export function AnswerPanel({
  subject, takesFocus = false, refused, leads, title, isTitled = true, placeholder, words, onWords, named, onNamed, signing, onKeep, onDiffers, standing, onCancel, children, more,
}: AnswerPanelProps) {
  const t = useTranslations('teachAi');
  const { signs, who, onWho, onSign } = signing;
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const decider = useRef<HTMLInputElement>(null);
  const [isKeeping, setIsKeeping] = useState(false);
  const [failure, setFailure] = useState<{ subject: string; why: string } | null>(null);
  const change = useRef<HTMLButtonElement>(null);
  const typedBy = (signs ?? who).trim();
  const decidedBy = (named ?? typedBy).trim();
  const by: SaidBy = { decidedBy, typedBy };
  const isNew = !standing || words !== standing.words || (named !== null && decidedBy !== standing.decidedBy);
  const canKeep = words.trim() !== '' && isNew && typedBy !== '' && decidedBy !== '';
  const focus = useFocusIntent();
  const signFromNow = () => {
    onSign(decidedBy);
    keepName();
  };
  const nameOther = (first: string) => {
    onNamed(first);
    focus.focus(decider);
  };
  const keepName = () => {
    onNamed(null);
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
    else void act(() => onKeep(words.trim(), by));
  };
  const differs = () => {
    if (!typedBy || !decidedBy) {
      (typedBy ? decider : name).current?.focus();
      return;
    }
    const sentence = t('ask.differs');
    const typed = words.trim();
    const adds = typed !== '' && typed !== standing?.words.trim();
    const said = !adds ? sentence : typed.startsWith(sentence) ? typed : `${sentence}\n${typed}`;
    void act(() => onDiffers!(said, by, typed));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (isImeComposing(event)) return;
    if (event.key === 'Enter' && holdsCommandKey(event)) {
      event.preventDefault();
      keep();
    } else if (event.key === 'Escape' && onCancel) {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  const cancel = onCancel ? <Button size="sm" variant="ghost" onClick={onCancel}>{t('cancel')}</Button> : null;
  const deciderField = named === null ? null : (
    <>
      <span aria-hidden className={cn(TERTIARY, 'flex-none')}>{t('ask.who')}</span>
      <Input
        ref={decider}
        aria-label={t('ask.who')}
        placeholder={t('ask.whoExample')}
        value={named}
        onFocus={(event) => event.target.select()}
        onChange={(event) => onNamed(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || isImeComposing(event)) return;
          event.preventDefault();
          event.stopPropagation();
          keepName();
        }}
        className={NAME_FIELD}
      />
    </>
  );
  const link = controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong' });
  return (
    <div ref={box} data-testid="teach-panel" onKeyDown={onKeyDown} className="flex min-w-0 flex-col">
      {isTitled ? <h4 key={subject} className="motion-swap-in break-words pb-2.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h4> : null}
      {children}
      <Textarea ref={field} size={isTitled ? 'lg' : 'md'} aria-label={title} rows={1} autoGrow value={words} onChange={(event) => onWords(event.target.value)} placeholder={placeholder} />
      {signs === null ? (
        // One line under a letter, open or not: it may not move under the press. The rules' column is too narrow for one.
        <div className={cn('flex min-w-0 items-center gap-x-3 gap-y-2 pt-2', !isTitled && 'flex-wrap')}>
          <span aria-hidden className={cn(TERTIARY, 'flex-none')}>{t('ask.sign')}</span>
          <Input ref={name} aria-label={t('ask.sign')} placeholder={t('ask.signExample')} value={who} onChange={(event) => onWho(event.target.value)} className={NAME_FIELD} />
          {deciderField}
          <button ref={change} type="button" onClick={() => (named === null ? nameOther('') : keepName())} className={cn(link, 'flex-none')} data-testid="teach-someone-else">
            {t(named === null ? 'ask.someoneElse' : 'ask.mine')}
          </button>
        </div>
      ) : named === null ? null : (
        <div className={cn('motion-swap-in flex min-w-0 items-center gap-x-3 gap-y-2 pt-2', !isTitled && 'flex-wrap')}>
          {deciderField}
          <button type="button" onClick={keepName} className={cn(link, 'min-w-0 truncate')}>{t('ask.keepName', { name: signs })}</button>
          <button type="button" disabled={!decidedBy} onClick={signFromNow} className={cn(link, 'flex-none')} data-testid="teach-sign-from-now">{t('ask.signFromNow')}</button>
        </div>
      )}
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
            <button ref={change} type="button" onClick={() => nameOther(signs)} className={cn(link, 'flex-none')} data-testid="teach-change-name">{t('ask.change')}</button>
          </p>
        ) : null}
      </div>
    </div>
  );
}
