import type { CheckRef, CommandFact, HostSystem, JobVerdict, LocalCheckRef, PathMarkId } from './checks-path-types';
import { PATH_MARKS } from './path-definition';

/**
 * A CI job's group from the files alone. A check counts as run before CI only when an Edit, Commit
 * or Push stage runs the same identity: a normalized command line, a check script or a script path
 * with the same arguments, or a declared check id. A name with other arguments is only noted.
 */

interface CheckItem extends CheckRef {
  /** A script or program Atlas does not read: what it checks is unknown. */
  unread: boolean;
  /** What runs, without its arguments (`cargo test`, `checkScript:test`), for the other-arguments note. */
  sameName: string | null;
}

export interface LocalChecks {
  byIdentity: ReadonlyMap<string, LocalCheckRef>;
  /** The `sameName` of every check a local stage runs, with whatever arguments. */
  names: ReadonlySet<string>;
}

/** Arguments that change every run (`--base=…`, `$FILES`) say nothing about what a command checks. */
const PER_RUN_ARGUMENT = /^(?:\$|--(?:base|shard|changed)=)/;

/** A command's arguments up to the first per-run one, with a trailing `--` dropped. O(words). */
function identityArguments(words: readonly string[]): string[] {
  const cut = words.findIndex((word) => PER_RUN_ARGUMENT.test(word));
  const kept = cut === -1 ? [...words] : words.slice(0, cut);
  while (kept.at(-1) === '--') kept.pop();
  return kept;
}

/** `npm run test -- --grep a` and `pnpm test --grep a` pass the script the same arguments. */
function withArguments(name: string, fact: CommandFact): string {
  const written = fact.tokens.slice(fact.programLength);
  return [name, ...identityArguments(written[0] === '--' ? written.slice(1) : written)].join(' ');
}

/** What one command checks, as identities. A declared command is known only by its declared ids. */
function checkItems(fact: CommandFact, checkNames: ReadonlyMap<string, string>): CheckItem[] {
  if (fact.declared !== null) {
    return fact.declared.map((id) => ({ identity: `declared:${id}`, label: checkNames.get(id) ?? id, tool: null, unread: false, sameName: null }));
  }
  if (fact.builds) return [];
  if (fact.kind === 'check' && fact.tool !== null) {
    const label = fact.toolCommand ?? fact.name;
    return [{ identity: `command:${fact.tokens.join(' ')}`, label, tool: fact.tool, unread: false, sameName: `command:${label}` }];
  }
  if (fact.kind === 'check' && fact.checkScript !== null) {
    const sameName = `checkScript:${fact.checkScript}`;
    return [{ identity: withArguments(sameName, fact), label: fact.checkScript, tool: null, unread: false, sameName }];
  }
  if (fact.kind === 'script' && fact.script !== null) {
    const sameName = `script:${fact.script}`;
    return [{ identity: withArguments(sameName, fact), label: fact.script, tool: null, unread: true, sameName }];
  }
  /* A program outside the tool table (`pytest`, `go test ./...`): only the same words match it. */
  const words = identityArguments(fact.tokens);
  return [{ identity: `program:${words.join(' ')}`, label: fact.name, tool: null, unread: true, sameName: `program:${fact.name}` }];
}

/** Every check the local stages run, keyed by identity; the first stage to run one names it. */
export function localChecks(
  sources: readonly { where: string; commands: readonly CommandFact[] }[],
  checkNames: ReadonlyMap<string, string>,
): LocalChecks {
  const byIdentity = new Map<string, LocalCheckRef>();
  const names = new Set<string>();
  for (const { where, commands } of sources) {
    for (const fact of commands) {
      for (const { unread: _unread, sameName, ...item } of checkItems(fact, checkNames)) {
        if (sameName !== null) names.add(sameName);
        if (!byIdentity.has(item.identity)) byIdentity.set(item.identity, { ...item, where });
      }
    }
  }
  return { byIdentity, names };
}

export function systemOf(runsOn: string): HostSystem {
  if (/windows/i.test(runsOn)) return 'windows';
  if (/macos|osx/i.test(runsOn)) return 'macos';
  if (/ubuntu|linux/i.test(runsOn)) return 'linux';
  return 'unknown';
}

/** A Windows job on a Mac, or a Mac job elsewhere; Linux runners stand in for any computer's checks. */
function runsOnAnotherSystem(job: HostSystem, host: HostSystem): boolean {
  if (host === 'unknown') return false;
  return (job === 'windows' || job === 'macos') && job !== host;
}

function markOf(otherSystems: number, ciOnly: number, local: number, unread: number): PathMarkId {
  if (otherSystems > 0) return 'ciOnly';
  if (ciOnly > 0) return local > 0 ? 'partlyLocal' : 'ciOnly';
  if (unread > 0) return 'cantTell';
  return 'local';
}

/** The job's group and the facts its verdict names; null for a job that runs no check (unlisted). */
export function jobVerdict(
  job: { commands: readonly CommandFact[]; runsOn: readonly string[] },
  local: LocalChecks,
  host: HostSystem,
  checkNames: ReadonlyMap<string, string>,
): JobVerdict | null {
  const items = new Map<string, CheckItem>();
  for (const fact of job.commands) for (const item of checkItems(fact, checkNames)) if (!items.has(item.identity)) items.set(item.identity, item);
  if (items.size === 0) return null;
  const localRefs: LocalCheckRef[] = [];
  const ciOnlyChecks: CheckRef[] = [];
  const unreadScripts: string[] = [];
  const otherArguments = new Set<string>();
  for (const { unread, sameName, ...item } of items.values()) {
    const match = local.byIdentity.get(item.identity);
    if (match) {
      localRefs.push({ ...item, where: match.where });
      continue;
    }
    if (unread) unreadScripts.push(item.label);
    else ciOnlyChecks.push(item);
    if (sameName !== null && local.names.has(sameName)) otherArguments.add(item.label);
  }
  const otherSystems = job.runsOn.filter((label) => runsOnAnotherSystem(systemOf(label), host));
  const sameToolOtherArgs = [...otherArguments];
  return {
    mark: markOf(otherSystems.length, ciOnlyChecks.length, localRefs.length, unreadScripts.length),
    otherSystems,
    ciOnlyChecks,
    localChecks: localRefs,
    unreadScripts,
    sameToolOtherArgs,
  };
}

/** Rows grouped in mark order; a mark with no rows has no group. */
export function groupByMark<Row extends { verdict: JobVerdict }>(rows: readonly Row[]): { mark: PathMarkId; rows: Row[] }[] {
  return PATH_MARKS.map((mark) => ({ mark: mark.id, rows: rows.filter((row) => row.verdict.mark === mark.id) })).filter(
    (group) => group.rows.length > 0,
  );
}
