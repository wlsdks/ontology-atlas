export function DrawnCheck({
  size,
  drawn = true,
  settle = false,
  strokeWidth = 2,
  className = "",
}: {
  size: number;
  drawn?: boolean;
  settle?: boolean;
  /** In the 24 box: a small mark needs more to keep its weight. */
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      data-drawn={drawn ? "draw" : "static"}
      className={className}
    >
      <path
        d="M20 6 9 17l-5-5"
        pathLength={1}
        className={drawn ? (settle ? "motion-check-draw motion-check-draw-settle" : "motion-check-draw") : undefined}
      />
    </svg>
  );
}
