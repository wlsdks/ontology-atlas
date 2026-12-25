import { cn } from '@/shared/lib/cn';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const TAIL = 9;
/** Worktrees often differ only in their last characters, so the first of two keeps more. */
const TAILS_OF_TWO = [4, 3] as const;

const SCRIPT_TAIL = 10;

/** `name` cut in its middle, where its last `tail` characters stay; `whole` when it is too short to be worth a cut. */
function Name({ name, tail, whole = false }: { name: string; tail: number; whole?: boolean }) {
  const characters = Array.from(segmenter.segment(name), part => part.segment);
  const isCut = characters.length > tail * 2;
  const cut = isCut ? characters.length - tail : characters.length;
  return (
    <>
      <span className={whole && !isCut ? 'flex-none' : cn('truncate', isCut && (tail < TAIL ? 'min-w-[2ch]' : 'min-w-[3ch]'))}>{characters.slice(0, cut).join('')}</span>
      <span className="flex-none">{characters.slice(cut).join('')}</span>
    </>
  );
}

/** A folder's name, or two of them, on one line. A name that is cut keeps its end. */
export function FolderName({ folder, className }: { folder: string; className?: string }) {
  const [first = '', second] = folder.split('/');
  return (
    <span title={folder} className={cn('flex min-w-0 overflow-hidden whitespace-pre', className)}>
      <Name name={first} tail={second === undefined ? TAIL : TAILS_OF_TWO[0]} />
      {second === undefined ? null : <><span className="flex-none">/</span><Name name={second} tail={TAILS_OF_TWO[1]} whole /></>}
    </span>
  );
}

/** A script's file name on one line; cut, it keeps its extension. */
export function ScriptName({ script, className }: { script: string; className?: string }) {
  return (
    <span title={script} className={cn('flex min-w-0 overflow-hidden whitespace-pre', className)}>
      <Name name={script} tail={SCRIPT_TAIL} />
    </span>
  );
}
