import type { Stop } from '../../../model/talk/line-of-work';

const PATH = { passed: 'm3 8.5 3.2 3.2L13 5', failed: 'm4 4 8 8M12 4l-8 8', unknown: 'M4 8h8' } as const;
const HOLDS_CLASS = { passed: 'text-[color:var(--color-status-success)]', failed: 'text-[color:var(--color-status-danger)]', unknown: 'text-[color:var(--color-text-secondary)]' } as const;

export interface Sign {
  is: keyof typeof PATH;
  /** It is still true of the files as they are, and only then has it a colour. */
  holds: boolean;
}

/** A passed check has a tick and what went wrong a cross; one whose outcome nobody knows the dash it has beside its name elsewhere. */
export const signOf = (stop: Stop): Sign => {
  if (stop.is !== 'check') return { is: 'failed', holds: false };
  return stop.outcome === 'passed' || stop.outcome === 'failed' ? { is: stop.outcome, holds: stop.stillStands } : { is: 'unknown', holds: false };
};

export const StopSign = ({ sign: { is, holds } }: { sign: Sign }) => (
  <svg aria-hidden viewBox="0 0 16 16" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" data-sign={is} data-holds={holds || undefined} className={`flex-none ${holds ? HOLDS_CLASS[is] : 'text-[color:var(--color-text-secondary)]'}`}><path d={PATH[is]} /></svg>
);
