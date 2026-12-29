import type { SessionHue } from '../../model/monitor-view';

/** A session's colour for a mark, an area or a bar: never for text. */
export const sessionColour = (hue: SessionHue): string => `var(--work-session-${hue ?? 'more'})`;
