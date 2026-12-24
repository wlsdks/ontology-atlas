/**
 * The mark of the one item being worked on: a dot whose halo breathes. The halo is a picture of its
 * own because WebKit moves a whole `<svg>` as a layer and repaints a shape that moves inside one.
 */
export function RunPulse() {
  return (
    <span aria-hidden className="relative inline-block size-3.5 shrink-0">
      <svg viewBox="0 0 14 14" className="motion-run-pulse absolute inset-0 size-full">
        <circle cx={7} cy={7} r={4} fill="var(--color-indigo-a40)" />
      </svg>
      <svg viewBox="0 0 14 14" className="absolute inset-0 size-full">
        <circle cx={7} cy={7} r={3.5} fill="var(--color-indigo-accent)" />
      </svg>
    </span>
  );
}
