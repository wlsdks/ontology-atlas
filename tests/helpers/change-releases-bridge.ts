import type { ReleaseHistory } from '../e2e/projects/change-release-histories';

export { LARGE_HISTORY, SMALL_HISTORY } from '../e2e/projects/change-release-histories';

type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

export interface ReleaseProbe { calls: { command: string; args: Record<string, unknown> }[]; holdWalks: boolean; releaseWalks: () => void }

/**
 * The release reads as the browser fake answers them (`tests/e2e/projects/change-releases-fixture.ts`),
 * as a wrap over the Changes bridge for a page in jsdom. `holdWalks` keeps each walk step until
 * `probe.releaseWalks()`.
 */
export function releasesBridge(history: ReleaseHistory, { holdWalks = false }: { holdWalks?: boolean } = {}) {
  const waiting: (() => void)[] = [];
  const probe: ReleaseProbe = { calls: [], holdWalks, releaseWalks: () => { probe.holdWalks = false; waiting.splice(0).forEach(resolve => resolve()); } };
  const hex = (value: number) => value.toString(16).padStart(40, '0');
  const lineHash = (position: number) => hex(0x100000 + position);
  const sideHash = (position: number) => hex(0x900000 + position);
  const now = Math.floor(Date.now() / 1000);
  const epochAt = (position: number) => now - 3_600 - position * 5_400;
  const TYPES = ['feat', 'fix', 'chore', 'docs', 'refactor'];
  const titleAt = (position: number) => position % 7 === 6 ? `Tidy step ${position}` : `${TYPES[position % TYPES.length]}(area-${position % 4}): step ${position}`;
  const checkout = new Set(history.checkout);
  const tags = history.tags.map(tag => ({ commit: tag.offBranch ? sideHash(tag.position) : lineHash(tag.position), committedAt: tag.offBranch ? epochAt(tag.position) + 2_700 : epochAt(tag.position), names: tag.names }));
  const tagged = new Set(tags.map(tag => tag.commit));
  const offParent = new Map(history.tags.filter(tag => tag.offBranch).map(tag => [sideHash(tag.position), tag.position]));
  const HEAD = lineHash(0);
  /** The first-parent history from `tip`, as line positions; an off-branch tip leads with -1. */
  const historyFrom = (tip: string) => {
    if (offParent.has(tip)) return { own: tip, from: offParent.get(tip)! };
    const at = Number.parseInt(tip, 16) - 0x100000;
    return { own: null, from: at };
  };
  const commitAt = (position: number) => ({
    hash: lineHash(position), subject: titleAt(position), message: `${titleAt(position)}\n\nWritten for the release fixture.`,
    committedAt: new Date(epochAt(position) * 1000).toISOString(),
    paths: [`src/area-${position % 4}/file-${position % 9}.ts`, ...(checkout.has(position) ? ['src/features/checkout/service.ts'] : [])],
  });
  const parseKey = (args: Record<string, unknown>) => String(args.snapshot ?? '');
  const wrap = (previous: Invoke): Invoke => async (command, args = {}) => {
    if (!/^git_(change|source)_release/.test(command)) return previous(command, args);
    probe.calls.push({ command, args });
    const snapshot = `releases-${history.commits}-${tags.length}`;
    const base = { sourceRoot: '/source/storefront', head: HEAD, line: 'main' };
    if (command.endsWith('_releases')) return { ...base, status: 'measured', snapshot, tags, unreadableNames: 0, partialReasons: [], walkStep: 20_000, walkLimit: 100_000 };
    if (parseKey(args) !== snapshot) return { status: 'stale' };
    if (command.endsWith('_walk')) {
      if (probe.holdWalks) await new Promise<void>(resolve => waiting.push(resolve));
      const skip = Number(args.skip);
      const { own, from } = historyFrom(String(args.tip));
      const length = (own ? 1 : 0) + history.commits - from;
      const end = Math.min(length, skip + 20_000);
      const kinds: number[] = [];
      const marks: { position: number; commit: string }[] = [];
      for (let index = skip; index < end; index++) {
        const linePosition = own ? (index === 0 ? null : from + index - 1) : from + index;
        const commit = linePosition === null ? own! : lineHash(linePosition);
        const title = linePosition === null ? 'fix: hotfix' : titleAt(linePosition);
        const type = /^(\w+)\(/.exec(title)?.[1] ?? /^(\w+):/.exec(title)?.[1];
        kinds.push(type ? TYPES.indexOf(type) : -1);
        if (tagged.has(commit)) marks.push({ position: index, commit });
      }
      return { status: 'measured', skip, kinds, types: TYPES, marks, ended: end === length };
    }
    const tip = String(args.tip);
    const start = args.base === null ? null : String(args.base);
    const { own, from } = historyFrom(tip);
    const stop = start === null ? history.commits : Number.parseInt(start, 16) - 0x100000;
    const commits = [...(own ? [{ ...commitAt(from), hash: own, subject: 'fix: hotfix', message: 'fix: hotfix', paths: ['src/hotfix.ts'] }] : []),
      ...Array.from({ length: Math.max(0, stop - from) }, (_, index) => commitAt(from + index))];
    const limited = commits.length > 2_000;
    const kept = commits.slice(0, 2_000);
    return { ...base, status: limited ? 'partial' : 'measured', snapshot: `span-${tip}-${start}`, base: start, tip: kept[0]?.hash ?? null, commits: kept, netPaths: [], limit: 2_000, partialReasons: limited ? ['commit-limit'] : [] };
  };
  return { probe, wrap };
}
