import type { ReactNode } from 'react';
import { CornerDownRight } from 'lucide-react';

import { controlClass } from '../control-class';
import { ICON_SIZE } from '../tokens/icon-size';

/** What a talk nobody has begun says first. */
export interface FirstWordsContent {
  title: string;
  more: string | null;
  /** What the questions are, over them. */
  asks: string;
  /** Questions to begin with: a press puts one in the message box, where the person sends it. */
  questions: readonly string[];
}

export const REST_LABEL_CLASS = 'flex h-8 shrink-0 items-center text-label leading-label text-[color:var(--color-text-tertiary)]';

/** `past`: the conversations of before, which say more to a person who comes back than what the panel is for. */
export function FirstWords({ words: { title, more, asks, questions }, past = null, onAsk }: { words: FirstWordsContent; past?: ReactNode; onAsk: (question: string) => void }) {
  return (
    <div data-testid="talk-first-words" className="flex flex-1 flex-col gap-4">
      {past ?? (
        <div className="flex flex-col gap-1">
          <p className="break-keep text-body-lg font-[var(--font-weight-emphasis)] leading-body-lg text-[color:var(--color-text-primary)]">{title}</p>
          {more ? <p className="break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{more}</p> : null}
        </div>
      )}
      {questions.length > 0 ? (
        <div className="mt-auto flex flex-col">
          <p className={REST_LABEL_CLASS}>{asks}</p>
          <ul className="-mx-2 flex flex-col">
            {questions.map((question) => (
              <li key={question}>
                <button
                  type="button"
                  onClick={() => onAsk(question)}
                  className={controlClass({ shape: 'row', size: 'md', tone: 'default', className: 'h-9 w-full gap-2 px-2 text-left text-body leading-body' })}
                >
                  <CornerDownRight size={ICON_SIZE.md} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
                  <span className="min-w-0 truncate">{question}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
