import { cn } from '@/shared/lib/cn';

/** Where a row stands on the line that comes down from its project: on it, in the project's own folder, or beside it, in a worktree. */
export type StemPlace = 'own' | 'worktree';

const LINE = 'pointer-events-none absolute w-px bg-[color:var(--color-border-strong)]';

/** The piece of a project's line that passes a row, whose state stands 17 px under its top. The last row ends it; in any other the branch begins beside the line, as two see-through strokes over each other would show a brighter spot. */
export function Stem({ place, isLit = false }: { place: StemPlace; /** The row is the open one, whose ground no line crosses. */ isLit?: boolean }) {
  if (place === 'own') {
    return (
      <span aria-hidden data-stem="own" className={isLit ? 'hidden' : 'contents group-hover/row:hidden'}>
        <span className={cn(LINE, 'left-4.5 top-0 h-1.5')} />
        <span className={cn(LINE, 'bottom-0 left-4.5 top-7 group-last/row:hidden')} />
      </span>
    );
  }
  return (
    <span aria-hidden data-stem="worktree" className="contents">
      <span className={cn(LINE, 'bottom-0 left-4.5 top-0 group-last/row:bottom-auto group-last/row:h-1.5')} />
      <svg width="15" height="12" viewBox="0 0 15 12" fill="none" className="pointer-events-none absolute left-4.5 top-1.5 [clip-path:inset(0_0_0_1px)] group-last/row:[clip-path:none] stroke-[color:var(--color-border-strong)]"><path d="M.5 0C.5 7 4 10.5 14 10.5" /></svg>
    </span>
  );
}

/** From a project's sign down to its first row. */
export const StemStart = () => <span aria-hidden className={cn(LINE, 'bottom-0 left-5.5 h-1.5')} />;
