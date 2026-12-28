import type { CSSProperties, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

export interface TicketLine {
  key: string;
  /** What was set, on the left half. */
  promise?: ReactNode;
  /** What stands opposite it, on the same line. */
  result?: ReactNode;
  /** The first line of the ticket, of a part, or of a part under a rule. */
  starts?: 'ticket' | 'part' | 'ruled';
  ends?: 'part' | 'ticket';
}

/** Two halves of paper that share their lines: joined by a seam, or torn along it. */
export function PaperTicket({ lines, isTorn, isTearing = false, className, testId }: { lines: readonly TicketLine[]; isTorn: boolean; /** It was joined a moment ago, and comes apart now. */ isTearing?: boolean; className?: string; testId?: string }) {
  const half = (side: 'promise' | 'result') => (
    <div className="paper-ticket-half" data-half={side}>
      {lines.map((line) => <div key={line.key} className="paper-ticket-line" data-starts={line.starts} data-ends={line.ends}>{line[side]}</div>)}
    </div>
  );
  return (
    <div data-testid={testId} data-torn={isTorn || undefined} style={{ '--ticket-rows': lines.length } as CSSProperties} className={cn('paper-ticket', isTearing && 'relative', className)}>
      {half('promise')}
      {half('result')}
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
  <div data-testid={testId} data-torn className={cn('paper-ticket grid-cols-[minmax(0,1fr)]', className)}>
    <div className="paper-ticket-half" data-half="promise"><div>{children}</div></div>
  </div>
);
