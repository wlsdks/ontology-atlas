import { cn } from '@/shared/lib/cn';

/** A macOS or Linux home folder at the start of a path. */
const HOME = /^\/(?:Users|home)\/[^/]+(?=\/|$)/;
/** The closing folders that stay whole when a path gives way. */
const TAIL_FOLDERS = 2;

/** `/Users/me/dev/atlas` → `~/dev/atlas`: the home folder said as a shell says it. */
export const homeShort = (path: string): string => path.replace(HOME, '~');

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
 * tells two worktrees apart, stay whole. The full path is its title.
 */
export function FolderPath({ path, className }: { path: string; className?: string }) {
  const short = homeShort(path);
  const parts = short.split('/');
  const cut = parts.length > TAIL_FOLDERS + 1 ? parts.slice(0, -TAIL_FOLDERS).join('/') + '/' : '';
  const tail = cut ? parts.slice(-TAIL_FOLDERS).join('/') : short;
  return (
    <span className={cn('flex min-w-0 font-mono', className)} title={path}>
      {cut ? <span className="min-w-0 truncate">{cut}</span> : null}
      <span className={cut ? 'flex-none whitespace-pre' : 'min-w-0 truncate'}>{tail}</span>
    </span>
  );
}
