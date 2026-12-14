import type { CheckRef, CommandFact, HostSystem, JobVerdict, LocalCheckRef, PathMarkId } from './checks-path-types';
import { PATH_MARKS } from './path-definition';

/**
 * A CI job's group from the files alone. A check counts as run before CI only when an Edit, Commit
 * or Push stage runs the same identity: a normalized command line, a check script, a script path or
 * a declared check id. Tool names alone never match; they are only noted.
 */

interface CheckItem extends CheckRef {
  /** A script Atlas does not read: what it checks is unknown. */
  unread: boolean;
}

export interface LocalChecks {
  byIdentity: ReadonlyMap<string, LocalCheckRef>;
  /** Tool commands (`cargo test`) any local stage runs, with whatever arguments. */
  toolCommands: ReadonlySet<string>;
}

/** What one command checks, as identities. A declared command is known only by its declared ids. */
function checkItems(fact: CommandFact, checkNames: ReadonlyMap<string, string>): CheckItem[] {
  if (fact.declared !== null) {
    return fact.declared.map((id) => ({ identity: `declared:${id}`, label: checkNames.get(id) ?? id, tool: null, unread: false }));
  }
  if (fact.kind === 'check' && fact.tool !== null) {
    return [{ identity: `command:${fact.tokens.join(' ')}`, label: fact.toolCommand ?? fact.name, tool: fact.tool, unread: false }];
  }
  if (fact.kind === 'check' && fact.checkScript !== null) {
    return [{ identity: `checkScript:${fact.checkScript}`, label: fact.checkScript, tool: null, unread: false }];
  }
  if (fact.kind === 'script' && fact.script !== null) {
    return [{ identity: `script:${fact.script}`, label: fact.script, tool: null, unread: true }];
  }
  return [];
}

/** Every check the local stages run, keyed by identity; the first stage to run one names it. */
export function localChecks(
  sources: readonly { where: string; commands: readonly CommandFact[] }[],
  checkNames: ReadonlyMap<string, string>,
): LocalChecks {
  const byIdentity = new Map<string, LocalCheckRef>();
  const toolCommands = new Set<string>();
  for (const { where, commands } of sources) {
    for (const fact of commands) {
      if (fact.toolCommand !== null) toolCommands.add(fact.toolCommand);
      for (const { unread: _unread, ...item } of checkItems(fact, checkNames)) {
        if (!byIdentity.has(item.identity)) byIdentity.set(item.identity, { ...item, where });
      }
    }
  }
  return { byIdentity, toolCommands };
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
  for (const { unread, ...item } of items.values()) {
    const match = local.byIdentity.get(item.identity);
    if (match) localRefs.push({ ...item, where: match.where });
    else if (unread) unreadScripts.push(item.label);
    else ciOnlyChecks.push(item);
  }
  const otherSystems = job.runsOn.filter((label) => runsOnAnotherSystem(systemOf(label), host));
  const sameToolOtherArgs = [
    ...new Set(ciOnlyChecks.filter((item) => item.tool !== null && local.toolCommands.has(item.label)).map((item) => item.label)),
  ];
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
