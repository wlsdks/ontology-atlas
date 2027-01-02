import { useMemo } from 'react';
import type { Components } from 'react-markdown';
import { useTranslations } from 'use-intl';

import { spelledOutInProse } from '@/features/agent-talk';
import type { TaskEnd } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { isExternalHttpUrl } from '@/shared/lib/desktop-shell/tauri-external-link';
import { MaskedWords } from '@/shared/ui/agent-dock/masked-words';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';
import { chatMarkdownFrames } from '@/shared/ui/chat-markdown/chat-markdown-frames';
import { Address } from '@/shared/ui/chat-markdown/plan-text';

import { leadOf } from '../../../model/talk/lead-of';
import type { TalkGroup, TalkRow } from '../../../model/talk/talk-rows';
import { AnswerFoot } from '../pass/AnswerFoot';
import { LeftOpen } from './LeftOpen';

const ADDRESSES: Components = {
  a: ({ href = '', children }) =>
    isExternalHttpUrl(href) ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <>{children}{String(children) === href ? null : <Address of={href} />}</>,
  img: ({ alt, src }) => <>{alt}<Address of={String(src ?? '')} /></>,
};

/** A table lies free as the prose does: thin lines and no box, what is compared at its left. */
const OPEN_TABLE: Components = {
  table: ({ node: _node, ...props }) => (
    <div className="atlas-scroll-quiet my-4 overflow-x-auto">
      <table {...props} className="w-full border-collapse text-left text-body leading-body [&_td]:border-t [&_td]:border-[color:var(--color-divider)] [&_td]:py-2 [&_td]:align-top [&_td]:text-[color:var(--color-text-secondary)] [&_td:first-child]:text-[color:var(--color-text-primary)] [&_td:not(:last-child)]:pr-4 [&_th]:pb-1.5 [&_th]:font-normal [&_th]:text-[color:var(--color-text-tertiary)] [&_th:not(:last-child)]:pr-4" />
    </div>
  ),
};

export function useTalkMarkdown(): Components {
  const t = useTranslations('agentTalk');
  return useMemo(() => ({ ...chatMarkdownFrames({ copy: t('codeCopy'), copied: t('codeCopied') }), ...OPEN_TABLE, ...ADDRESSES }), [t]);
}

/** A code block reaches as far as the other boxes, and its code stands in line with the words. */
const WORDS_CLASS = cn(
  'select-text text-pretty text-[color:var(--color-text-secondary)] [&>*:first-child]:text-[color:var(--color-text-primary)] [&_p]:mb-2.5 [&_ul]:my-2.5 [&_ol]:my-2.5',
  '[&>[data-chat-code]]:-mx-4 [&>[data-chat-code]]:rounded-panel [&>[data-chat-code]]:bg-[color:var(--terminal-ground)] [&>[data-chat-code]>div]:pl-3.75 [&>[data-chat-code]>div]:pr-2 [&>[data-chat-code]>pre]:px-3.75',
);
/** The sentence that says what came of it, and close under it the rest of its paragraph. */
const LEAD_CLASS = 'text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [&>p]:mb-1';

export interface AgentWordsProps {
  row: Extract<TalkRow, { kind: 'words' }>;
  markdown: Components;
  /** It is what its turn was answered with. */
  isAnswer: boolean;
  /** Of the answer: the foot stands under it. */
  foot: { end: TalkGroup['end'] } | null;
  /** The end its report was told with. */
  taskEnd: TaskEnd | null;
  /** Its turn is the last one. */
  isNewest: boolean;
}

/** A message of the agent: its first sentence, where that says what came of the work, the rest, and what it leaves open. */
export function AgentWords({ row, markdown, isAnswer, foot, taskEnd, isNewest }: AgentWordsProps) {
  return (
    <MaskedWords shown={row.text} original={row.original}>
      {(text, showOriginal) => {
        // The original is the whole text, so its report stands in it.
        const told = text === row.text ? row.told : undefined;
        const words = spelledOutInProse(told ? told.others : text);
        const parted = isAnswer ? leadOf(words) : null;
        return (
          <>
            {/* The same element before and after its turn ends: words drawn anew would leave the page for a moment. */}
            <div data-testid="talk-words" className={cn(CHAT_MARKDOWN, WORDS_CLASS)}>
              {parted ? <div data-testid="talk-lead" className={LEAD_CLASS}><ChatMarkdown text={parted.lead} components={markdown} /></div> : null}
              <ChatMarkdown text={parted ? parted.rest : words} components={markdown} />
              {showOriginal}
            </div>
            {told ? <LeftOpen report={told.report} end={taskEnd} isNewest={isNewest} /> : null}
            {foot ? <AnswerFoot text={text} masked={row.text} original={row.original} end={foot.end} isNewest={isNewest} /> : null}
          </>
        );
      }}
    </MaskedWords>
  );
}
