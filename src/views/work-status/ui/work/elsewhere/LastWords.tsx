import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { Said, TerminalProgram } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';

import type { WordsOfSession } from '../../../model/use-last-words';
import { useTalkMarkdown } from '../talk/TalkGroupRows';
import { closingOf } from './closing-of';
import { useTerminalName } from './StateSentence';

/** One text under its name. One taller than its fold ends in a fade, over its closing words, and opens on a press. */
function Words({ name, said, terminal, testId, foldClass, closing, children }: { name: string; said: Said; terminal: TerminalProgram | null; testId: string; foldClass: string; closing?: ReactNode; children: ReactNode }) {
  const t = useTranslations('workStatus');
  const terminalName = useTerminalName()(terminal);
  const box = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isTaller, setIsTaller] = useState(false);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setIsTaller(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [said.text, isOpen]);
  const isFolded = !isOpen && isTaller;
  return (
    <section aria-label={name} data-testid={testId} className="grid grid-cols-[minmax(0,1fr)] justify-items-start gap-1.5">
      <h4 className="text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]">{name}</h4>
      <div ref={box} data-folded={isFolded} className={cn('w-full', !isOpen && [foldClass, 'overflow-hidden'], isFolded && '[mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)]')}>{children}</div>
      {isFolded ? closing : null}
      {isFolded ? <Button size="xs" variant="outline" onClick={() => setIsOpen(true)}>{t('conversation.allWords')}</Button> : null}
      {!isFolded && said.isCut ? <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('outside.goesOn', { terminal: terminalName })}</p> : null}
    </section>
  );
}

/** What the person last asked and, once the agent rests, what it answered: the answer first, for it may hold a question. Drawn as Work's own talk draws an answer: no picture is loaded. */
export function LastWords({ words, isAtRest, terminal }: { words: WordsOfSession; isAtRest: boolean; terminal: TerminalProgram | null }) {
  const t = useTranslations('workStatus.outside');
  const markdown = useTalkMarkdown();
  const { request, answer } = words;
  const drawn = (text: string) => <div className={cn(CHAT_MARKDOWN, 'w-full wrap-anywhere')}><ChatMarkdown text={text} components={markdown} /></div>;
  // An agent asks at the end of what it says, so a fold never hides that.
  const closing = answer === null ? null : closingOf(answer);
  return (
    <>
      {answer && isAtRest ? <Words name={t('answer')} said={answer} terminal={terminal} testId="work-last-answer" foldClass="max-h-88" closing={closing === null ? undefined : drawn(closing)}>{drawn(answer.text)}</Words> : null}
      {request ? <Words name={t('request')} said={request} terminal={terminal} testId="work-last-request" foldClass="max-h-44"><p className="whitespace-pre-wrap break-keep wrap-anywhere text-body-lg leading-prose text-[color:var(--color-text-primary)]">{request.text}</p></Words> : null}
    </>
  );
}
