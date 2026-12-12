/**
 * Set-down: a figure the app has just placed lands on its surface, scaling to 1 while it fades in over
 * `--motion-settle` on `--motion-ease-place`. A ring that encloses a mark lands from wider than it
 * rests, so it closes onto the mark; a small mark of its own lands from smaller, so it grows into its
 * place. Reduced motion shows the figure already set down (`gateway.css`, `.door-motion-layers`).
 */
const SET_DOWN_SCALE = {
  /** A ring around a concept, as the map's stale ring. */
  ring: 1.35,
  /** A mark of its own, as the ≠ on a line whose accounts differ or the icon beside a label. */
  mark: 0.6,
} as const;

export type SetDownFigure = keyof typeof SET_DOWN_SCALE;

/** The two keyframes of a set-down from the figure's start scale to rest. */
export function setDownKeyframes(figure: SetDownFigure): Keyframe[] {
  return [
    { opacity: 0, transform: `scale(${SET_DOWN_SCALE[figure]})` },
    { opacity: 1, transform: 'scale(1)' },
  ];
}
