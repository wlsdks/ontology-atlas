import { cn } from '@/shared/lib/cn';
import { homeShort } from '@/shared/lib/work-status/home-short';

/** The closing folders that stay whole when a path gives way. */
const TAIL_FOLDERS = 2;
/** A start of this many signs stays whole. A longer one keeps room for as many, as in `~/dev/…`; the last is wider than the others. */
const START_KEPT = 7;

/** A path said whole, home as `~`. A line ends only after a slash; a name longer than the line is the one thing that breaks. */
export function WholePath({ path }: { path: string }) {
  return (
    <span className="font-mono" title={path}>
      {homeShort(path).split(/(?<=\/)/).map((part, index) => <span key={index} className="inline-block max-w-full break-words">{part}</span>)}
    </span>
  );
}

/**
 * A folder in mono, home as `~`, giving way in its middle so its last two folders, the part that
 * tells two worktrees apart, stay whole as long as they fit; then they give way at their end. The
 * full path is its title.
 */
export function FolderPath({ path, className }: { path: string; className?: string }) {
  const short = homeShort(path);
  const parts = short.split('/');
  const cut = parts.length > TAIL_FOLDERS + 1 ? parts.slice(0, -TAIL_FOLDERS).join('/') : '';
  // The slash goes with what stays, so that a cut reads `~/dev/…/shop-worktrees/fix`.
  const tail = cut ? '/' + parts.slice(-TAIL_FOLDERS).join('/') : short;
  return (
    <span className={cn('flex min-w-0 font-mono', className)} title={path}>
      {cut ? <span className={cn('truncate', cut.length > START_KEPT ? 'min-w-[7.5ch]' : 'flex-none')}>{cut}</span> : null}
      {/* It takes no part in the shrinking: a hundredth of a pixel less, and WebKit cuts its last letter. */}
      <span className={cn('truncate', cut ? 'max-w-[calc(100%-7.5ch)] flex-none' : 'min-w-0')}>{tail}</span>
    </span>
  );
}
