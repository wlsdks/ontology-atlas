import { CornerDownRight } from 'lucide-react';

import { controlClass } from '../control-class';
import { ICON_SIZE } from '../tokens/icon-size';

/** What a talk nobody has begun says first. */
export interface FirstWordsContent {
  title: string;
  more: string | null;
  /** Questions to begin with: a press puts one in the message box, where the person sends it. */
  questions: readonly string[];
}

export function FirstWords({ words: { title, more, questions }, onAsk }: { words: FirstWordsContent; onAsk: (question: string) => void }) {
  return (
    <div data-testid="talk-first-words" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="break-keep text-body-lg font-[var(--font-weight-emphasis)] leading-body-lg text-[color:var(--color-text-primary)]">{title}</p>
        {more ? <p className="break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{more}</p> : null}
      </div>
      {questions.length > 0 ? (
        <ul className="-mx-2 flex flex-col">
          {questions.map((question) => (
            <li key={question}>
              <button
                type="button"
                onClick={() => onAsk(question)}
                className={controlClass({ shape: 'row', size: 'lg', tone: 'default', className: 'w-full gap-2.5 px-2 text-left' })}
              >
                <CornerDownRight size={ICON_SIZE.md} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
                <span className="min-w-0 truncate">{question}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
