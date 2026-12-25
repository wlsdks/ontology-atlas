import type { ReactNode } from 'react';

import { StageLines, type StageLine } from './StageLines';

/** A task without its agent's terminal: what is to be said of it, the one thing to do next, and quietly what it was. */
export function RestingStage({ text, about, what, children }: { text: string; about?: readonly StageLine[]; what?: readonly StageLine[]; children: ReactNode }) {
  return (
    <div data-testid="work-resting" className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto p-5 text-center text-body leading-body text-[color:var(--color-text-secondary)]">
      <div className="my-auto grid max-w-prose justify-items-center gap-3">
        <p role="status" data-testid="work-agent-ended">{text}</p>
        {about && about.length > 0 ? <div className="max-h-60 max-w-full overflow-y-auto text-left"><StageLines lines={about} /></div> : null}
        {children}
        {what && what.length > 0 ? <div className="mt-3 max-h-60 max-w-full overflow-y-auto text-left"><StageLines lines={what} isQuiet /></div> : null}
      </div>
    </div>
  );
}
