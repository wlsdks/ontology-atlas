const SIZE = 12;

/** The mark the map sets on a line whose accounts differ (a ring holding `≠`), beside the words that name it. */
export function DiffersMark({ size = SIZE }: { size?: number }) {
  const middle = SIZE / 2;
  return (
    <svg aria-hidden width={size} height={size} viewBox={`0 0 ${SIZE} ${SIZE}`} className="flex-none text-[color:var(--organization-map-differs)]">
      <circle cx={middle} cy={middle} r={middle - 1} fill="var(--organization-map-ground)" stroke="currentColor" strokeWidth="1" />
      <path d={`M${middle - 2.5} ${middle - 1.5}h5M${middle - 2.5} ${middle + 1.5}h5M${middle - 1.5} ${middle + 3.5}l3 -7`} fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}
