import type { LimitRest } from '../../../model/talk/limit-rest';

const RADIUS = 5.6;
const AROUND = 2 * Math.PI * RADIUS;
const INK = 'stroke-[color:var(--color-text-secondary)]';

/** A ring that fills until the limit resets, and then the sign that the task can go on. */
export function LimitMark({ rest, size }: { rest: LimitRest; size: 14 | 28 }) {
  return (
    <svg aria-hidden data-glyph="limit" data-is={rest.is} width={size} height={size} viewBox="0 0 14 14" fill="none" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
      {rest.is === 'waits' || rest.is === 'starts' ? (
        <>
          <circle cx="7" cy="7" r={RADIUS} strokeWidth="1.6" className="stroke-[color:var(--color-overlay-3)]" />
          <circle cx="7" cy="7" r={RADIUS} strokeWidth="1.6" strokeDasharray={`${AROUND * (rest.is === 'starts' ? 1 : Math.max(0.03, rest.passed))} ${AROUND}`} transform="rotate(-90 7 7)" className={`${INK} transition-[stroke-dasharray] duration-[var(--motion-slow)] motion-reduce:transition-none`} />
        </>
      ) : rest.is === 'canGoOn' ? (
        <>
          <circle cx="7" cy="7" r={RADIUS} strokeWidth="1.2" className={INK} />
          <path d="M5.8 4.9 9 7 5.8 9.1z" className="fill-[color:var(--color-text-secondary)]" />
        </>
      ) : (
        <>
          <circle cx="7" cy="7" r={RADIUS} strokeWidth="1.2" strokeDasharray="1.8 2" className="stroke-[color:var(--color-text-tertiary)]" />
          <path d="M7 4.4V7l1.7 1.2" strokeWidth="1.2" className={INK} />
        </>
      )}
    </svg>
  );
}
