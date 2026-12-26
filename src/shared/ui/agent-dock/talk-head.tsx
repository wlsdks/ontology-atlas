import { useId, useState, type ReactNode } from 'react';

import { controlClass } from '../control-class';

/** The app's talk under its title: where what it sends goes, over the line Moru stands on at the right. */
export interface TalkHeadProps {
  label: string;
  /** Who runs it and where what it sends goes. */
  sentence: string;
  /** A door beside the sentence, such as the log of what was sent. */
  action?: ReactNode;
  /** Once somebody has spoken the sentence folds behind `foldedAs`, and who answers stands in its place. */
  begun?: { name: string | null; agent: string; model?: string | null; foldedAs: string } | null;
}

/** With the title over it, the head is 78 px in every state, so the line never moves under his feet. */
export function TalkHead({ label, sentence, action = null, begun = null }: TalkHeadProps) {
  const [isOpen, setOpen] = useState(false);
  const sentenceId = useId();
  const words = (
    <p id={sentenceId} data-testid="talk-head-sentence" className="break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">
      {sentence}
      {action ? <> {action}</> : null}
    </p>
  );
  return (
    <section aria-label={label} data-testid="talk-head" className="shrink-0">
      <div className="flex h-[52px] items-end border-b border-[color:var(--color-divider)] pr-[72px]">
        {begun ? (
          <div className="flex min-w-0 flex-1 items-center gap-2 pb-2">
            {begun.name ? <span className="shrink-0 text-body font-[var(--font-weight-strong)] leading-body text-[color:var(--color-text-primary)]">{begun.name}</span> : null}
            <span data-testid="talk-head-agent" className="min-w-0 truncate text-body leading-body text-[color:var(--color-text-tertiary)]">{begun.agent}</span>
            {begun.model ? <span className="min-w-0 shrink-[9999] truncate font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">{begun.model}</span> : null}
            <button
              type="button"
              data-testid="talk-head-sent"
              aria-expanded={isOpen}
              aria-controls={isOpen ? sentenceId : undefined}
              onClick={() => setOpen((was) => !was)}
              className={controlClass({ shape: 'link', size: 'sm', tone: 'default', hoverInk: 'strong', className: 'ml-auto shrink-0' })}
            >
              {begun.foldedAs}
            </button>
          </div>
        ) : <div className="self-start">{words}</div>}
      </div>
      {begun && isOpen ? <div className="pt-2">{words}</div> : null}
    </section>
  );
}
