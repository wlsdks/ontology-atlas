/**
 * The first map an agent is making of a folder, kept for the launch so a person who leaves the Map
 * comes back to the folders it has read and to how it ended. The conversation reports it; nothing
 * is read from the disk and nothing is kept after a quit.
 */
export interface FirstMapRun {
  startedAt: number;
  /** The file being read, below the project; null when the agent named none. */
  reading: string | null;
  /** Every file it named while reading, below the project. */
  read: ReadonlySet<string>;
  ended: 'stopped' | 'without-a-map' | null;
  /** The turn while it runs, reported wherever its conversation is kept; null between turns. */
  turn: { asking: boolean; stopping: boolean } | null;
  /** Stops the turn, whether or not a screen shows its conversation. */
  stop: (() => void) | null;
}

const runs = new Map<string, FirstMapRun>();
const listeners = new Set<() => void>();

function set(folder: string, run: FirstMapRun | null): void {
  if (run) runs.set(folder, run);
  else runs.delete(folder);
  for (const listener of listeners) listener();
}

export const firstMapRuns = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  read: (folder: string | null): FirstMapRun | null => (folder === null ? null : runs.get(folder) ?? null),
  /** Goes on with a run that is still open, as after coming back to the Map; else begins one. */
  goOn(folder: string, turn: NonNullable<FirstMapRun['turn']>, at: number): void {
    const run = runs.get(folder);
    if (!run || run.ended !== null) set(folder, { startedAt: at, reading: null, read: new Set(), ended: null, turn, stop: null });
    else if (run.turn?.asking !== turn.asking || run.turn.stopping !== turn.stopping) set(folder, { ...run, turn });
  },
  /** Its conversation reports no turn: between turns, or while one screen hands it to the next. */
  pause(folder: string): void {
    const run = runs.get(folder);
    if (run?.turn) set(folder, { ...run, turn: null });
  },
  stopWith(folder: string, stop: (() => void) | null): void {
    const run = runs.get(folder);
    if (run && run.ended === null && run.stop !== stop) set(folder, { ...run, stop });
  },
  name(folder: string, files: readonly string[]): void {
    const run = runs.get(folder);
    const [first] = files;
    if (!run || run.ended !== null || first === undefined) return;
    if (run.reading === first && files.every((file) => run.read.has(file))) return;
    set(folder, { ...run, reading: first, read: new Set([...run.read, ...files]) });
  },
  end(folder: string, ended: NonNullable<FirstMapRun['ended']>): void {
    const run = runs.get(folder);
    if (run && run.ended === null) set(folder, { ...run, reading: null, ended, turn: null, stop: null });
  },
  forget(folder: string): void {
    if (runs.has(folder)) set(folder, null);
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const PATH_KEYS = ['path', 'filePath', 'file_path'] as const;
/** Where Atlas's own survey tool lists the files it opens in one call. */
const LIST_KEYS = ['sourceReads', 'paths', 'files'] as const;

function namedIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (!isRecord(value)) return [];
  const own = PATH_KEYS.map((key) => value[key]).find((path): path is string => typeof path === 'string');
  const listed = LIST_KEYS.flatMap((key) => {
    const list = value[key];
    return Array.isArray(list) ? list.flatMap(namedIn) : [];
  });
  const inside = isRecord(value.arguments) ? namedIn(value.arguments) : [];
  return [...listed, ...inside, ...(own === undefined ? [] : [own])];
}

/** The files one tool call names inside `project`, below it; a path elsewhere, or the project itself, is left out. */
export function filesNamedBy(rawInput: unknown, project: string): string[] {
  const root = `${project.replaceAll('\\', '/').replace(/\/+$/, '')}/`;
  const files = (isRecord(rawInput) ? namedIn(rawInput) : []).flatMap((path) => {
    const spelled = path.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
    const isWhole = spelled.startsWith('/') || /^[a-zA-Z]:\//.test(spelled);
    const below = spelled.startsWith(root) ? spelled.slice(root.length) : isWhole ? '' : spelled;
    return below === '' || below === '.' || below.split('/').includes('..') ? [] : [below];
  });
  return [...new Set(files)];
}
