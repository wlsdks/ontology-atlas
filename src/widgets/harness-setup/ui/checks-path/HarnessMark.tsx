/** The drawings a Checks mark can wear; which mark wears which is the path model's choice. */
export const HARNESS_MARK_SHAPES = ['filled', 'half', 'ring', 'dashed'] as const;

export type HarnessMarkShape = (typeof HARNESS_MARK_SHAPES)[number];

const CENTER = 6;
const PEN = 1.5;
/** Inset by half the pen, so the stroke's outer edge meets the 12-unit box. */
const RADIUS = CENTER - PEN / 2;
/** Six equal dashes close the ring without a short seam at the start. */
const DASH_PATH_LENGTH = 24;
const DASH_PATTERN = '2 2';
const LEFT_HALF_DISC = `M${CENTER} ${CENTER - RADIUS}A${RADIUS} ${RADIUS} 0 0 0 ${CENTER} ${CENTER + RADIUS}Z`;

/**
 * One Checks mark at `--harness-mark-size`. The four shapes differ by drawing, never by hue: the ink
 * is the surrounding text colour. Without `label` it is decorative, since the words beside it say it.
 */
export function HarnessMark({ shape, label }: { shape: HarnessMarkShape; label?: string }) {
  const named = label !== undefined && label !== '';
  return (
    <svg
      viewBox="0 0 12 12"
      data-harness-mark-shape={shape}
      className="size-[var(--harness-mark-size)] shrink-0"
      {...(named ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <circle
        cx={CENTER}
        cy={CENTER}
        r={RADIUS}
        fill={shape === 'filled' ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={PEN}
        {...(shape === 'dashed' ? { pathLength: DASH_PATH_LENGTH, strokeDasharray: DASH_PATTERN } : {})}
      />
      {shape === 'half' ? <path d={LEFT_HALF_DISC} fill="currentColor" /> : null}
    </svg>
  );
}
