import { memo, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { spelledOutInProse } from '@/features/agent-talk';
import { withoutPictureLines } from '@/shared/lib/agent-chat/chat-pictures';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { MessagePictures } from '@/shared/ui/agent-dock/message-pictures';
import { PersonWords } from '@/shared/ui/agent-dock/person-words';
import { controlClass } from '@/shared/ui/control-class';

/** A message to the agent, wherever it was written; a long one shows its first lines and opens. */
export const PersonSaid = memo(function PersonSaid({ text, added }: { text: string; added: string | null }) {
  const t = useTranslations('workStatus.conversation');
  const [isWhole, setIsWhole] = useState(false);
  const [isCut, setIsCut] = useState(false);
  const words = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = words.current;
    if (!element || isWhole) return undefined;
    const observer = new ResizeObserver(() => setIsCut(element.scrollHeight > element.clientHeight + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [isWhole, text]);
  return (
    <PersonWords data-testid="talk-person" pictures={<MessagePictures text={text} />}>
      <span ref={words} className={cn('block wrap-anywhere', !isWhole && 'line-clamp-12')}>{spelledOutInProse(withoutPictureLines(text))}</span>
      {isCut && !isWhole ? <Button size="xs" variant="outline" data-testid="talk-all-words" className="mt-2" onClick={() => setIsWhole(true)}>{t('allWords')}</Button> : null}
      {added === null ? null : <Added text={added} />}
    </PersonWords>
  );
});

/** Atlas put it behind the person's words and it went out with them, so it is told apart and can be read. */
function Added({ text }: { text: string }) {
  const t = useTranslations('workStatus.conversation');
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" data-testid="talk-added" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className={controlClass({ shape: 'link', tone: 'default', hoverInk: 'strong', className: 'mt-1 flex gap-1 text-label' })}>
        <ChevronRight aria-hidden size={12} className={cn('flex-none transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', isOpen && 'rotate-90')} />
        {t('addedReport')}
      </button>
      {isOpen ? <span data-testid="talk-added-text" className="mt-1 block text-label leading-label text-[color:var(--color-text-secondary)] wrap-anywhere">{text}</span> : null}
    </>
  );
}
