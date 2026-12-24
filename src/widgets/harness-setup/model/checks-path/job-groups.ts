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
  /** False when the written words do not say which arguments the check gets (`npm run x --flag`). */
  matchable: boolean;
}

export interface LocalChecks {
  byIdentity: ReadonlyMap<string, LocalCheckRef>;
  /** The `sameName` of every check a local stage runs, with whatever arguments. */
  names: ReadonlySet<string>;
  /** False when no local hook exists: then even a CI check Atlas cannot read runs only in CI. */
  anyRuns: boolean;
}

/**
 * Flags whose value changes every run (`--base=…`) say nothing about what a command checks. Every
 * other word stays, a variable (`$FILES`) or a matrix value (`${{ … }}`) included.
 */
const PER_RUN_FLAGS = new Set(['--base', '--changed', '--shard']);

/** The words that say what a command checks: per-run flags dropped, a trailing `--` too. O(words). */
function identityArguments(words: readonly string[]): string[] {
  const kept: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    if (PER_RUN_FLAGS.has(word)) index += 1;
    else if (!PER_RUN_FLAGS.has(word.slice(0, word.indexOf('=')))) kept.push(word);
  }
  while (kept.at(-1) === '--') kept.pop();
  return kept;
}

/** The runner's own flags between it and what it runs (`pnpm -r`, `--filter web`, `make -C sub`). */
function runnerFlags(fact: CommandFact): string[] {
  return fact.tokens.slice(1, fact.programLength - 1).filter((word) => word !== 'run' && word !== 'run-script');
}

/**
 * What a script gets. npm passes the words after its `--` (`npm run x -- a` is `pnpm x a`) and keeps
 * a flag written before it for itself, so those words cannot be compared; pnpm and yarn pass `--` on.
 */
function scriptArguments(fact: CommandFact): { words: string[]; matchable: boolean } {
  const written = fact.tokens.slice(fact.programLength);
  if (fact.tokens[0] !== 'npm') return { words: written, matchable: true };
  const separator = written.indexOf('--');
  const before = separator === -1 ? written : written.slice(0, separator);
  const after = separator === -1 ? [] : written.slice(separator + 1);
  return { words: [...before, ...after], matchable: !before.some((word) => word.startsWith('-')) };
}

function withArguments(name: string, fact: CommandFact): { identity: string; matchable: boolean } {
  const { words, matchable } = scriptArguments(fact);
  return { identity: [name, ...runnerFlags(fact), ...identityArguments(words)].join(' '), matchable };
}

/** What one command checks, as identities. A declared command is known only by its declared ids. */
function checkItems(fact: CommandFact, checkNames: ReadonlyMap<string, string>): CheckItem[] {
  if (fact.declared !== null) {
    return fact.declared.map((id) => ({ identity: `declared:${id}`, label: checkNames.get(id) ?? id, tool: null, unread: false, sameName: null, matchable: true }));
  }
  if (fact.builds) return [];
  if (fact.kind === 'check' && fact.tool !== null) {
    const label = fact.toolCommand ?? fact.name;
    return [{ identity: `command:${fact.tokens.join(' ')}`, label, tool: fact.tool, unread: false, sameName: `command:${label}`, matchable: true }];
  }
  if (fact.kind === 'check' && fact.checkScript !== null) {
    const sameName = `checkScript:${fact.checkScript}`;
    return [{ ...withArguments(sameName, fact), label: fact.checkScript, tool: null, unread: false, sameName }];
  }
  if (fact.kind === 'script' && fact.script !== null) {
    const sameName = `script:${fact.script}`;
    return [{ ...withArguments(sameName, fact), label: fact.script, tool: null, unread: true, sameName }];
  }
  /* A program outside the tool table (`pytest`, `go test ./...`): only the same words match it. */
  const words = identityArguments(fact.tokens);
  return [{ identity: `program:${words.join(' ')}`, label: fact.name, tool: null, unread: true, sameName: `program:${fact.name}`, matchable: true }];
}

/**
 * What one local command checks, as identities, and whether any of it is a script or program Atlas
 * does not read. A build checks nothing: no identities.
 */
export function commandChecks(fact: CommandFact, checkNames: ReadonlyMap<string, string>): { identities: string[]; unread: boolean } {
  const items = checkItems(fact, checkNames);
  return { identities: items.map((item) => item.identity), unread: items.some((item) => item.unread) };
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
      for (const { unread: _unread, sameName, matchable, ...item } of checkItems(fact, checkNames)) {
        if (sameName !== null) names.add(sameName);
        if (matchable && !byIdentity.has(item.identity)) byIdentity.set(item.identity, { ...item, where });
      }
    }
  }
  return { byIdentity, names, anyRuns: sources.length > 0 };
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
  for (const { unread, sameName, matchable, ...item } of items.values()) {
    const match = matchable ? local.byIdentity.get(item.identity) : undefined;
    if (match) {
      localRefs.push({ ...item, where: match.where });
      continue;
    }
    if (unread && local.anyRuns) unreadScripts.push(item.label);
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
