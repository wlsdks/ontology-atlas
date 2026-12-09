import { StateMark, type StateShape } from '@/shared/ui/marks/state-mark';

import type { UnknownFigure } from '../model/unknown-figures';

/** Not read yet is hollow, needs a run is half filled, for you is a filled diamond. */
export const FIGURE_SHAPE: Readonly<Record<UnknownFigure, StateShape>> = {
  unread: 'hollow',
  needsRun: 'half',
  forYou: 'diamond',
};

/** A figure's mark. */
export function FigureMark({ figure, size, className }: { figure: UnknownFigure; size?: number; className?: string }) {
  return <StateMark shape={FIGURE_SHAPE[figure]} size={size} className={className} />;
}
