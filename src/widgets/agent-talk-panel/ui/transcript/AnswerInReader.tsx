import type { Components } from 'react-markdown';
import { useTranslations } from 'use-intl';

import { firstSentence } from '@/shared/lib/agent-chat/first-sentence';
import { Chip } from '@/shared/ui';
import { MaskedWords } from '@/shared/ui/agent-dock/masked-words';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';

import type { AnswerFold } from '../chat-panel/chat-panel-props';
import { CitedChatMarkdown } from '../chat-markdown/CitedChatMarkdown';

/** An answer that stands in the reader: its first sentence with the citations, then where the rest is. */
export function AnswerInReader({ text, original, fold, streaming, components }: {
  text: string;
  /** What was written, where `text` stands masked. */
  original: string | undefined;
  fold: Extract<AnswerFold, { inReader: unknown }>;
  streaming: boolean;
  components: Components;
}) {
  const t = useTranslations('agentTalk.inReader');
  return (
    <div
      data-talk-entry="agent"
      data-talk-folded="in-reader"
      data-talk-streaming={streaming ? 'true' : undefined}
      className="flex flex-col items-start gap-1.5"
    >
      <MaskedWords shown={firstSentence(text)} original={original === undefined ? undefined : firstSentence(original)}>
        {(sentence, showOriginal) => <div className={CHAT_MARKDOWN}><CitedChatMarkdown text={sentence} isStreaming={streaming} components={components} />{showOriginal}</div>}
      </MaskedWords>
      {/* The sentence may still be on its way; where it will stand is said once it has. */}
      {streaming ? null : fold.onOpen ? (
        <Chip data-testid="talk-answer-door" onClick={fold.onOpen} tone="secondary" hoverInk="strong">
          {t(fold.inReader === 'report' ? 'seeReport' : 'seeAnswer')}
        </Chip>
      ) : (
        <p data-testid="talk-answer-place" className="break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">
          {t(fold.inReader === 'report' ? 'report' : 'answer')}
        </p>
      )}
    </div>
  );
}
