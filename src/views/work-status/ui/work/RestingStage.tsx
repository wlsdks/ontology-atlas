import type { ReactNode } from 'react';

import { homeShort } from '../ask/FolderPath';

/** A task without a terminal: what it was, where it stands and the one thing to do next. */
export function RestingStage({ text, lines, action, children }: { text: string; lines: readonly string[]; action: ReactNode; children?: ReactNode }) {
  return (
    <div data-testid="work-resting" className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-5 py-10">
      <div className="my-auto grid w-full max-w-130 justify-items-start gap-4 pb-10 text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">
        <p role="status" data-testid="work-agent-ended">{text}</p>
        {lines.length > 0 ? (
          <pre className="max-h-60 w-full overflow-y-auto whitespace-pre-wrap break-words rounded-panel bg-[color:var(--color-panel)] px-4 py-3 font-mono text-label leading-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{lines.map(homeShort).join('\n')}</pre>
        ) : null}
        {action}
        {children}
      </div>
    </div>
  );
}
