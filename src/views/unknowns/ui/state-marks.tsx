import { cn } from '@/shared/lib/cn';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { StateMark, type StateShape } from '@/shared/ui/marks/state-mark';

import type { UnknownFigure } from '../model/unknown-figures';

/** The words of each figure, which are the ones Needs you gives the same rows. */
export const FIGURE_LABEL = {
  unread: 'figureUnread',
  needsRun: 'figureNeedsRun',
  question: 'figureQuestion',
  kept: 'figureKept',
} as const satisfies Record<UnknownFigure, string>;

/** Not read yet is hollow, needs a run is half filled, what a person decides is a filled diamond. */
export const FIGURE_SHAPE: Readonly<Record<Exclude<UnknownFigure, 'question'>, StateShape>> = {
  unread: 'hollow',
  needsRun: 'half',
  kept: 'diamond',
};

/** A figure's mark; a question wears the glyph Needs you gives it. */
export function FigureMark({ figure, size = 12, className }: { figure: UnknownFigure; size?: number; className?: string }) {
  if (figure !== 'question') return <StateMark shape={FIGURE_SHAPE[figure]} size={size} className={className} />;
  return <AtlasIcon name="unknowns" size={size} className={cn('flex-none text-[color:var(--color-text-primary)]', className)} />;
}
