import type { CheckProgramsSummary } from './checks-path-types';
import { isRecord, readYaml } from './read-yaml';
import { normalizeCommandWords, shellCommands } from './shell-commands';

/**
 * `.github/check-programs.yml`, format version 1: which checks each program a hook or workflow
 * calls runs. Atlas reads it and runs nothing. Any rule broken makes the whole file unreadable,
 * so a half-valid file never turns a job's group.
 */

const FORMAT_VERSION = 1;
const CHECK_ID = /^[a-z0-9][a-z0-9-]*$/;
const MAX_NAME_LENGTH = 2000;

export interface ProgramEntry {
  command: string;
  /** Normalized words; an entry matches a command whose words start with these. */
  words: readonly string[];
  checks: readonly string[];
}

export type CheckPrograms =
  | { state: 'absent' }
  | { state: 'unreadable'; path: string }
  | { state: 'read'; path: string; checks: ReadonlyMap<string, string>; programs: readonly ProgramEntry[] };

function commandWords(command: string): string[] | null {
  const commands = shellCommands(command);
  if (commands.length !== 1) return null;
  const words = normalizeCommandWords(commands[0].words);
  return words.length > 0 ? words : null;
}

function readChecks(value: unknown): Map<string, string> | null {
  if (!isRecord(value)) return null;
  const checks = new Map<string, string>();
  for (const [id, name] of Object.entries(value)) {
    if (!CHECK_ID.test(id) || typeof name !== 'string') return null;
    const trimmed = name.trim();
    if (trimmed === '' || trimmed.length > MAX_NAME_LENGTH) return null;
    checks.set(id, trimmed);
  }
  return checks;
}

function readPrograms(value: unknown, checks: ReadonlyMap<string, string>): ProgramEntry[] | null {
  if (!Array.isArray(value)) return null;
  const programs: ProgramEntry[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.command !== 'string' || !Array.isArray(entry.checks)) return null;
    const words = commandWords(entry.command);
    if (words === null) return null;
    const key = words.join(' ');
    if (seen.has(key)) return null;
    seen.add(key);
    const ids = entry.checks;
    if (!ids.every((id): id is string => typeof id === 'string' && checks.has(id))) return null;
    programs.push({ command: entry.command, words, checks: [...new Set(ids)] });
  }
  return programs;
}

export function readCheckPrograms(file: { path: string; text: string } | null): CheckPrograms {
  if (file === null) return { state: 'absent' };
  const unreadable = { state: 'unreadable', path: file.path } as const;
  const parsed = readYaml(file.text);
  if (!parsed.ok || !isRecord(parsed.value) || parsed.value.version !== FORMAT_VERSION) return unreadable;
  const checks = readChecks(parsed.value.checks);
  if (checks === null) return unreadable;
  const programs = readPrograms(parsed.value.programs, checks);
  if (programs === null) return unreadable;
  return { state: 'read', path: file.path, checks, programs };
}

function startsWithWords(words: readonly string[], prefix: readonly string[]): boolean {
  return prefix.length <= words.length && prefix.every((word, index) => words[index] === word);
}

/**
 * The checks the file declares for a command's words: the longest entry whose words prefix them,
 * token for token (`--lane=gate` never matches `--lane=gates`). Null when the file is silent.
 * O(entries × words).
 */
export function declaredChecks(programs: CheckPrograms, words: readonly string[]): readonly string[] | null {
  if (programs.state !== 'read') return null;
  const normalized = normalizeCommandWords(words);
  let best: ProgramEntry | null = null;
  for (const entry of programs.programs) {
    if ((best === null || entry.words.length > best.words.length) && startsWithWords(normalized, entry.words)) best = entry;
  }
  return best?.checks ?? null;
}

export function checkNames(programs: CheckPrograms): ReadonlyMap<string, string> {
  return programs.state === 'read' ? programs.checks : new Map();
}

export function programsSummary(programs: CheckPrograms): CheckProgramsSummary {
  return programs.state === 'read' ? { state: 'read', path: programs.path } : programs;
}
