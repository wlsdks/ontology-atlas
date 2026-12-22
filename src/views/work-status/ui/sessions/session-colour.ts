import type { SessionHue } from '../../model/monitor-view';

/** The colour of a session's marks, as its tile wears it. */
export const sessionColour = (hue: SessionHue): string => (hue === null ? 'var(--work-session-more)' : `var(--work-session-${hue})`);

/** Uncommitted files in a folder two sessions share belong to neither. */
export const UNOWNED_COLOUR = 'var(--work-unheld)';
