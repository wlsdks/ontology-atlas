import { cn } from '@/shared/lib/cn';
import type { PlaceNamed } from '@/shared/lib/tickets/relations/use-relation-words';

/**
 * A place on one line. Of a folder that does not fit the end is kept; one that would then read as another has a short
 * name, which begins with what differs.
 */
export function PlaceName({ name: { text, isPath, short }, className, pathClassName }: { name: PlaceNamed; className?: string; pathClassName?: string }) {
  if (!isPath) return <span title={text} className={cn('min-w-0 truncate', className)}>{text}</span>;
  if (short !== undefined) return <span title={text} className={cn('min-w-0 truncate font-mono font-normal', className, pathClassName)}><span aria-hidden>{short}</span><span className="sr-only">{text}</span></span>;
  return <span title={text} className={cn('min-w-0 truncate text-left font-mono font-normal [direction:rtl]', className, pathClassName)}><bdi>{text}</bdi></span>;
}
