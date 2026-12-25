import type { ReactNode } from 'react';

import { homeShort } from '../ask/FolderPath';

const LINES_CLASS = 'max-h-60 max-w-full overflow-y-auto whitespace-pre-wrap wrap-anywhere font-terminal text-code';

/** A task without its agent's terminal: what is to be said of it, the one thing to do next, and quietly what it was. */
export function RestingStage({ text, about, what, children }: { text: string; about?: readonly string[]; what?: readonly string[]; children: ReactNode }) {
  return (
    <div data-testid="work-resting" className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto p-5 text-center text-body leading-body text-[color:var(--color-text-secondary)]">
      <div className="my-auto grid max-w-prose justify-items-center gap-3">
        <p role="status" data-testid="work-agent-ended">{text}</p>
        {about && about.length > 0 ? <pre className={`${LINES_CLASS} text-[color:var(--color-text-primary)]`}>{about.map(homeShort).join('\n')}</pre> : null}
        {children}
        {what && what.length > 0 ? <pre className={`${LINES_CLASS} mt-3 text-[color:var(--color-text-tertiary)]`}>{what.map(homeShort).join('\n')}</pre> : null}
      </div>
    </div>
  );
}
