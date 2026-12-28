import { useId, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** What a document's own text leaves to a person. */
export const AskMark = ({ className }: { className?: string }) => <svg aria-hidden data-ask-mark width={ICON_SIZE.lg} height={ICON_SIZE.lg} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" className={cn('flex-none text-[color:var(--color-status-warning)]', className)}>
  <circle cx="8" cy="8" r="6.6" strokeDasharray="2.4 2.2" />
  <path d="M6.3 6.4a1.75 1.75 0 1 1 2.6 1.55c-.6.35-.9.65-.9 1.25M8 11.2v.05" />
</svg>;

/** The page's question where it stands in a document: who asks, the question, why, and the way to answer. */
export function AskedCard({ mark, kicker, asked, why, isQuiet = false, isSettled = false, askedTestId = 'asked-question', testId, children }: {
  mark?: ReactNode;
  kicker?: ReactNode;
  asked: ReactNode;
  why?: ReactNode;
  /** The question is answered: it steps back behind its result. */
  isQuiet?: boolean;
  /** A result stands in the question's place, on the ground every settled answer has. */
  isSettled?: boolean;
  askedTestId?: string;
  testId?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return <section aria-labelledby={headingId} data-testid={testId} className={cn('-mx-4 my-6 p-4', isSettled ? 'rounded-card bg-[color:var(--color-panel)]' : 'rounded-panel bg-[color:var(--color-frame)]')}>
    {kicker ? <p className="mb-1.5 flex items-center gap-2 text-body text-[color:var(--color-text-tertiary)]">{mark}<span className="min-w-0">{kicker}</span></p> : null}
    <h3 id={headingId} data-asked tabIndex={-1} data-testid={askedTestId} className={cn(isSettled ? 'text-body-lg' : 'text-question', 'font-[var(--font-weight-emphasis)] outline-hidden transition-colors duration-[var(--motion-fast)] [overflow-wrap:anywhere] [word-break:keep-all]', isQuiet ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]')}>{asked}</h3>
    {why ? <p data-testid="asked-why" className="mt-1.5 text-body-lg text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere] [word-break:keep-all]">{why}</p> : null}
    {children}
  </section>;
}
