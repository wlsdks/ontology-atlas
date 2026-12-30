import { cn } from '@/shared/lib/cn';

import type { SessionHue } from '../../model/monitor-view';
import { sessionColour } from '../bar/session-colour';

/** The mark of a step that runs now, in its session's colour. */
export const RunningBar = ({ hue, small = false }: { hue: SessionHue; small?: boolean }) => (
  <span aria-hidden className={cn('h-1 flex-none rounded-full', small ? 'w-2' : 'w-2.5')} style={{ background: sessionColour(hue) }} />
);
