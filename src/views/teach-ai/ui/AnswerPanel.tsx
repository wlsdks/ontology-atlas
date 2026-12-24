import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, controlClass, Textarea } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';

import { isTyping, KeepFailure, STRONG_TITLE, TERTIARY } from './teach-parts';

export interface AnswerPanelProps {
  /** What the panel is about: the field takes the focus when it changes. */
  subject: string;
  title: string;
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
  /** A press that keeps nothing, at the end of the last line. */
  aside?: ReactNode;
  /** False until the page has settled: a returning page keeps its scroll. */
  mayScroll: RefObject<boolean>;
}

/** Where a person writes a rule, in its place on the page: a question's answer, a correction. */
export function AnswerPanel({
  subject, title, placeholder, words, onWords, signs, who, onWho, onKeep, onDiffers, standing, onCancel, children, more, aside, mayScroll,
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
  const keepName = () => {
    setOther(null);
    change.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    const panel = box.current;
    const element = field.current;
    if (!panel || !element) return;
    if (panel.contains(document.activeElement) || !isTyping()) {
      element.focus({ preventScroll: true });
      element.setSelectionRange(element.value.length, element.value.length);
    }
    if (mayScroll.current) panel.scrollIntoView?.({ block: 'nearest' });
  }, [mayScroll, subject]);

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
        {named !== null ? (
          <Input
            ref={name}
            autoFocus
            aria-label={t('ask.who')}
            value={named}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setOther({ subject, name: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || isImeComposing(event)) return;
              event.preventDefault();
              event.stopPropagation();
              keepName();
            }}
            className="motion-swap-in w-48 flex-none"
          />
        ) : asksName ? (
          <Input ref={name} aria-label={t('ask.who')} placeholder={t('ask.whoExample')} value={who} onChange={(event) => onWho(event.target.value)} className="motion-swap-in w-48 flex-none" />
        ) : null}
      </div>
      {failure?.subject === subject ? <KeepFailure why={failure.why} /> : null}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button size="sm" disabled={!canKeep} onClick={keep} data-testid="teach-keep">{t('ask.keep')}</Button>
        {onDiffers ? <Button size="sm" variant="outline" onClick={differs}>{t('ask.differs')}</Button> : null}
        {more}
        {onCancel ? <Button size="sm" variant="ghost" onClick={onCancel}>{t('cancel')}</Button> : null}
      </div>
      {signs === null && !aside ? null : (
        <div className="flex min-w-0 items-center justify-between gap-4">
          {signs === null ? null : (
            <p className={cn(TERTIARY, 'flex min-w-0 items-center gap-2')}>
              {named === null ? <span className="min-w-0 truncate">{t('ask.decidedBy', { name: signs })}</span> : null}
              <button
                ref={change}
                type="button"
                onClick={() => (named === null ? setOther({ subject, name: signs }) : keepName())}
                className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong' }), '-my-2', named === null ? 'flex-none' : 'min-w-0 truncate')}
                data-testid="teach-change-name"
              >
                {named === null ? t('ask.change') : t('ask.keepName', { name: signs })}
              </button>
            </p>
          )}
          {aside}
        </div>
      )}
    </div>
  );
}
