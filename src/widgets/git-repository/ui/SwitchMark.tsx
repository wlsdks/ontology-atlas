/** A switch as Git's bar and its GitHub place draw it. The knob is cut out of the track, so the ground of the press shows through it. */
export const SwitchedOn = () => (
  <svg aria-hidden width={24} height={14} viewBox="0 0 24 14" fill="currentColor" className="shrink-0 text-[color:var(--color-indigo-accent)]">
    <path fillRule="evenodd" d="M7 0h10a7 7 0 0 1 0 14H7A7 7 0 0 1 7 0Zm10 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z" />
  </svg>
);

export const SwitchedOff = () => (
  <svg aria-hidden width={24} height={14} viewBox="0 0 24 14" fill="none" className="shrink-0 text-[color:var(--color-text-tertiary)]">
    <rect x={0.667} y={0.667} width={22.667} height={12.667} rx={6.333} stroke="currentColor" strokeWidth={1.333} />
    <circle cx={7} cy={7} r={4} fill="currentColor" />
  </svg>
);
