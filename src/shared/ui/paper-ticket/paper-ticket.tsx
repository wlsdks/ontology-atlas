import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { stopsSecondPress } from '@/shared/lib/overlays/second-press';

interface PaperTicketProps {
  /** What was promised. */
  stub: ReactNode;
  /** What came of it. */
  body: ReactNode;
  isTorn: boolean;
  /** It was joined a moment ago, and comes apart now. */
  isTearing?: boolean;
  className?: string;
  testId?: string;
}

/** Two halves of paper, each with its own lines: joined by a seam, or torn along it. */
export function PaperTicket({ stub, body, isTorn, isTearing = false, className, testId }: PaperTicketProps) {
  return (
    <div data-testid={testId} data-torn={isTorn || undefined} className={cn('paper-ticket', isTearing && 'relative', className)}>
      <div className="paper-ticket-half" data-half="promise"><div>{stub}</div></div>
      <div className="paper-ticket-half" data-half="result"><div>{body}</div></div>
      {isTorn && isTearing ? <div aria-hidden className="paper-ticket-tear"><div className="paper-ticket-strip" /></div> : null}
    </div>
  );
}

/** The half that somebody has, and the empty place of the one still to come. */
export function LoneStub({ stub, children, className, testId }: { stub: ReactNode; children: ReactNode; className?: string; testId?: string }) {
  return (
    <div data-testid={testId} data-torn className={cn('paper-ticket', className)}>
      <div className="paper-ticket-cast"><div className="paper-ticket-half" data-half="promise"><div>{stub}</div></div></div>
      <div className="paper-ticket-vacant flex min-w-0 flex-col items-start" data-half="result">{children}</div>
    </div>
  );
}

/** Work with no ticket: what was done, torn along the side where the promise should be. */
export function LoneBody({ vacant, children, className, testId }: { vacant: ReactNode; children: ReactNode; className?: string; testId?: string }) {
  return (
    <div data-testid={testId} data-torn className={cn('paper-ticket', className)}>
      <div className="paper-ticket-vacant grid content-center" data-half="promise">{vacant}</div>
      <div className="paper-ticket-cast"><div className="paper-ticket-half" data-half="result"><div>{children}</div></div></div>
    </div>
  );
}

/** A ticket about to be written, torn along its right side, with nothing opposite. */
export const LooseStub = ({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) => (
  <div ref={stopsSecondPress} data-testid={testId} data-torn className={cn('paper-ticket grid-cols-[minmax(0,1fr)]', className)}>
    <div className="paper-ticket-half" data-half="promise"><div>{children}</div></div>
  </div>
);
