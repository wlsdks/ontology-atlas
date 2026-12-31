import { TERTIARY } from './tones';

/** From the scope to the place beyond it, in the head and in every row alike. */
export const ToArrow = () => (
  <svg aria-hidden width={12} height={10} viewBox="0 0 12 10" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className={`flex-none ${TERTIARY}`}>
    <path d="M1 5H11M7.5 1.5L11 5L7.5 8.5" />
  </svg>
);
