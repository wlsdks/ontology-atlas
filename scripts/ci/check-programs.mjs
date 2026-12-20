#!/usr/bin/env node
/**
 * Writes `.github/check-programs.yml`: for each script a Git hook or CI workflow calls, the checks
 * it runs. Harness › Checks reads the file to tell which CI jobs also run before a push; it runs
 * nothing. `--check` regenerates and fails when the committed file differs.
 *
 * Every id comes from code: a CI lane's checks from the planner (`commandsForLane` over the full
 * plan for the system its job's `runs-on` names, plus the rule rows the planner passes on as
 * written), two commands share an id only when one is the package script whose body is the other,
 * and every `node scripts/…` call and package-script build in a workflow or `.githooks/pre-push`
 * must match an entry, so no script is left to guess.
 *
 * One id is shared by assertion instead: `vitest-on-reached-unit-files`, between
 * `prepush-unit-plan.mjs` and the unit lane's `--changed` run. Both select the `src/` tests a change
 * reaches without perf or contract tests; `check-programs.test.mjs` derives both and fails when
 * either domain moves (docs/records/decisions/2026-12-14-check-programs-unit-credit-asserted-f058973d-082d-4549-abc3-d23c7a6e9f0a.md).
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { parse, stringify } from 'yaml';

import { buildImpactPlan, commandLane, PACKAGE_SCRIPT_CHECKS, PROGRAM_SIZE_COMMAND } from './classify-change.mjs';
import { commandsForLane, MACOS_ONLY_GATE_COMMANDS } from './run-ci-lane.mjs';
import { importCheckRules } from '../lib/ci/focused-check-suggestions.mjs';

export const CHECK_PROGRAMS_PATH = '.github/check-programs.yml';
const WORKFLOW_DIRECTORY = '.github/workflows';
const HOOK_FILES = Object.freeze(['.githooks/pre-push']);
const LANE_RUNNER = 'node scripts/ci/run-ci-lane.mjs';

/** The lanes whose plan passes a matching rule row's command on as written, beside the full set. */
const RULE_ROW_LANES = Object.freeze(['gates', 'unit', 'mcp']);

const REACHED_UNIT_FILES = Object.freeze({ id: 'vitest-on-reached-unit-files', name: 'vitest run on the unit files the change reaches' });

/**
 * Checks a CI lane runs that its full plan cannot show: the unit lane's affected run takes a
 * per-change base, and the pre-push unit plan selects the same files before the push (the one
 * asserted equivalence the header names).
 */
const LANE_SHARED_CHECKS = Object.freeze({ unit: [REACHED_UNIT_FILES] });

/**
 * Scripts a workflow or hook calls outside the lane runner. `nothing`: it runs no check (a planner,
 * a build, a recorder, a stager); `itself`: the script is the check; otherwise the check it hands
 * to the hook. A row that no workflow or hook calls fails the generator, so the table cannot rot.
 */
export const SCRIPT_PROGRAMS = Object.freeze([
  { command: 'node scripts/packaging/build-site-data.mjs', runs: 'nothing' },
  { command: 'node scripts/ci/classify-change.mjs', runs: 'nothing' },
  { command: 'node scripts/ci/prepush-times-record.mjs', runs: 'nothing' },
  { command: 'node scripts/ci/prepush-unit-plan.mjs', runs: REACHED_UNIT_FILES },
  { command: 'node scripts/ci/prepush-unit-record.mjs', runs: 'nothing' },
  { command: 'node scripts/ci/prune-superseded-caches.mjs', runs: 'nothing' },
  { command: 'node scripts/ci/rerun-lost-jobs.mjs', runs: 'nothing' },
  { command: 'node scripts/ci/quarantine.mjs check-expiry', runs: 'itself' },
  { command: 'node scripts/ci/quarantine.mjs run-browser', runs: 'itself' },
  { command: 'node scripts/ci/quarantine.mjs run-unit', runs: 'itself' },
  { command: 'node scripts/ci/rust-impact.mjs', runs: 'nothing' },
  { command: 'node scripts/ci/rust-test-crates.mjs', runs: 'nothing' },
  { command: 'node scripts/ci/wait-for-run-artifact.mjs', runs: 'nothing' },
  { command: 'node scripts/desktop-release/build-updater-manifest.mjs', runs: 'nothing' },
  { command: 'node scripts/desktop-release/check-macos-release-secrets.mjs', runs: 'itself' },
  { command: 'node scripts/desktop-release/check-release-full-checks.mjs', runs: 'itself' },
  { command: 'node scripts/desktop-release/release-files/bind-release-digests.mjs', runs: 'itself' },
  { command: 'node scripts/desktop-release/release-files/find-release-files.mjs', runs: 'nothing' },
  { command: 'node scripts/desktop-release/release-files/take-release-files.mjs', runs: 'itself' },
  { command: 'node scripts/desktop-release/release-rehearsal.mjs --check-versions', runs: 'itself' },
  { command: 'node scripts/desktop-release/sign-macos-mcp-program.mjs', runs: 'nothing' },
  { command: 'node scripts/desktop/check-release-ci-runs.mjs', runs: 'itself' },
  { command: 'node scripts/desktop/find-passing-run-of-tree.mjs', runs: 'nothing' },
  { command: 'node scripts/desktop/package-macos-dmg.mjs --prepare', runs: 'nothing' },
  { command: 'node scripts/download/stage-macos-release-assets.mjs', runs: 'nothing' },
  { command: 'node scripts/download/stage-windows-release-assets.mjs', runs: 'nothing' },
  // Refuses a push whose untracked files could hide a missing input, then lists files for lanes.
  { command: 'node scripts/lib/prepush/fast-checks.mjs', runs: 'itself' },
  { command: 'node scripts/lib/ci/focused-checks-proof.mjs', runs: 'nothing' },
  { command: 'node scripts/mcp/server-build/build-stale-server.mjs', runs: 'nothing' },
  { command: 'node scripts/mcp/server-build/wait-for-server-build.mjs', runs: 'nothing' },
  { command: 'node scripts/lib/heavy-slots.mjs share', runs: 'nothing' },
  // `--skip-verify` builds without the check the script otherwise runs, so only that form is listed.
  { command: 'node scripts/packaging/build-mcp-binary.mjs --debug --skip-verify', runs: 'nothing' },
  { command: 'node scripts/packaging/build-mcp-binary.mjs --skip-verify', runs: 'nothing' },
  { command: 'node scripts/packaging/verify-mcp-binary.mjs', runs: 'itself' },
  { command: 'node scripts/registry-snapshots/build-acp-registry.mjs --check', runs: 'itself' },
  { command: 'node scripts/registry-snapshots/build-mcp-catalogue.mjs --check-online', runs: 'itself' },
  { command: 'node scripts/release/stage-linux-release-assets.mjs', runs: 'nothing' },
  { command: 'node scripts/release/verify-updater-signature.mjs', runs: 'itself' },
  { command: 'node scripts/vault/validate-vault.mjs', runs: 'itself' },
  { command: 'node scripts/vault/vault-freshness-drift.mjs', runs: 'itself' },
  { command: 'node scripts/verify-linux/check-glibc-floor.mjs', runs: 'itself' },
  { command: 'node scripts/verify-linux/verify-linux-app-launch.mjs', runs: 'itself' },
  { command: 'node scripts/verify-macos/verify-macos-app-launch.mjs', runs: 'itself' },
  { command: 'node scripts/verify-windows/verify-windows-app-launch.mjs', runs: 'itself' },
  { command: 'node scripts/web/indexnow.mjs changed', runs: 'nothing' },
  { command: 'node scripts/web/indexnow.mjs submit', runs: 'nothing' },
]);

/**
 * Package-script builds a workflow or hook calls as `pnpm <script>`. `nothing`: it only builds;
 * `unread`: it also verifies what it built, so it stays undeclared and the reader cannot tell. A
 * build call without a row, or a row nothing calls, fails the generator.
 */
export const PACKAGE_SCRIPT_BUILDS = Object.freeze([
  { script: 'build', runs: 'unread' },
  { script: 'build:site', runs: 'unread' },
  { script: 'desktop:build:windows', runs: 'unread' },
  { script: 'docs-vault:build', runs: 'nothing' },
  { script: 'mcp:build-binary', runs: 'unread' },
  { script: 'mcp:build-bundle', runs: 'unread' },
  { script: 'mcp:differential:build', runs: 'nothing' },
]);

/** `runs-on` labels to the `process.platform` value `commandsForLane` plans for. */
const RUNNER_PLATFORMS = Object.freeze([
  [/^ubuntu-/, 'linux'],
  [/^macos-/, 'darwin'],
  [/^windows-/, 'win32'],
]);

/** A wrapper whose checks are those of the command after its `--`. */
const WRAPPERS = Object.freeze(['node scripts/ci/run-with-retry.mjs']);

/** Hook lanes that read a file list the hook wrote, so the list's checks cannot be read off the line. */
export const FILE_LIST_LANES = Object.freeze([
  { command: 'xargs -0 pnpm exec eslint --max-warnings=0 --no-warn-ignored --', id: 'eslint-on-changed-files', name: 'eslint on the files this branch changed' },
  { command: 'xargs -0 pnpm exec node --test --', id: 'node-test-on-reached-files', name: 'node --test on the script tests the change reaches' },
]);

/** Arguments that change per run; an identity stops before the first of them. */
const PER_RUN_ARGUMENT = /^--(?:base|shard|changed)=/;
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_ID_LENGTH = 64;
/** The reader's bound (`check-programs-file.ts`); a name is never cut, the reader truncates it on screen. */
const MAX_NAME_LENGTH = 2000;

/**
 * Splits a command into words, removing quotes; a quoted run joins the word it touches, as in a
 * shell. One pass over the text, O(length); nothing is expanded or evaluated.
 */
export function commandWords(text) {
  const words = [];
  let word = '';
  let quote = null;
  let inWord = false;
  for (const character of String(text)) {
    if (quote) {
      if (character === quote) quote = null;
      else word += character;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      inWord = true;
    } else if (/\s/.test(character)) {
      if (inWord) words.push(word);
      word = '';
      inWord = false;
    } else {
      word += character;
      inWord = true;
    }
  }
  if (inWord) words.push(word);
  return words;
}

/** The reader's normalization (`.github/check-programs.yml`, format 1): leading `pnpm exec` and `npx` dropped. */
export function normalizedWords(text) {
  const words = commandWords(text);
  if (words[0] === 'pnpm' && words[1] === 'exec') return words.slice(2);
  if (words[0] === 'npx') return words.slice(1);
  return words;
}

export function isWordPrefix(prefix, words) {
  return prefix.length > 0 && prefix.length <= words.length && prefix.every((word, index) => word === words[index]);
}

/** Words joined back into one line the reader splits into the same words. */
function writtenCommand(words) {
  return words.map((word) => (/^[^\s'"]+$/.test(word) ? word : `"${word}"`)).join(' ');
}

/**
 * Each `node scripts/…` call in a shell text, from `node` to the first unquoted `;`, `&`, `|`, `)`,
 * `<`, `>` or backtick. Comment lines are skipped and backslash continuations joined first.
 */
export function scriptCalls(text) {
  return shellCalls(text, /(?<![\w./$-])node\s+scripts\//g);
}

/** Each `pnpm <name>` call in a shell text, read as `scriptCalls` reads a `node scripts/…` call. */
export function packageScriptCalls(text) {
  return shellCalls(text, /(?<![\w./$-])pnpm\s+(?!exec\b)[a-z][\w:-]*/g);
}

function shellCalls(text, start) {
  const calls = [];
  const lines = String(text).replace(/\\\r?\n/g, ' ').split(/\r?\n/);
  for (const line of lines) {
    if (line.trim().startsWith('#')) continue;
    for (const match of line.matchAll(start)) {
      let end = match.index;
      let quote = null;
      for (; end < line.length; end += 1) {
        const character = line[end];
        if (quote) {
          if (character === quote) quote = null;
        } else if (character === '"' || character === "'") {
          quote = character;
        } else if (/[;&|)<>`]/.test(character) || (character === '#' && /\s/.test(line[end - 1]))) {
          break;
        }
      }
      calls.push(line.slice(match.index, end).trim());
    }
  }
  return calls;
}

/** Every step's `run:` text with its job's id and `runs-on`, in file order; an unreadable workflow throws. */
export function workflowRuns(yamlText) {
  const workflow = parse(yamlText, { maxAliasCount: 100 });
  const runs = [];
  for (const [job, body] of Object.entries(workflow?.jobs ?? {})) {
    for (const step of body?.steps ?? []) {
      if (typeof step?.run === 'string') runs.push({ job, runsOn: body['runs-on'], text: step.run });
    }
  }
  return runs;
}

/** The platform a `runs-on` value names, or null for an expression, a list or a self-hosted label. */
export function runnerPlatform(runsOn) {
  if (typeof runsOn !== 'string') return null;
  return RUNNER_PLATFORMS.find(([pattern]) => pattern.test(runsOn))?.[1] ?? null;
}

function laneOf(words) {
  const runnerWords = normalizedWords(LANE_RUNNER);
  if (!isWordPrefix(runnerWords, words)) return null;
  return words.slice(runnerWords.length).find((word) => word.startsWith('--lane='))?.slice('--lane='.length) ?? null;
}

/**
 * Each lane a workflow calls, to the platform of the job that calls it. Throws on a job whose
 * `runs-on` names no known system, and on a lane jobs on two systems call: the file holds one
 * program per command.
 */
export function lanePlatforms(workflowTexts) {
  const platforms = new Map();
  for (const [path, text] of [...workflowTexts].sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (const { job, runsOn, text: run } of workflowRuns(text)) {
      for (const call of scriptCalls(run)) {
        const lane = laneOf(normalizedWords(call));
        if (!lane) continue;
        const platform = runnerPlatform(runsOn);
        if (!platform) throw new Error(`${path}: job ${job} calls lane ${lane} on ${JSON.stringify(runsOn ?? null)}, which names no system`);
        const known = platforms.get(lane);
        if (known && known !== platform) throw new Error(`lane ${lane} runs on both ${known} and ${platform}; the file holds one program per command`);
        platforms.set(lane, platform);
      }
    }
  }
  return new Map([...platforms].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** `lane <name> <command>` lines of a hook, each command unquoted. */
export function hookLaneCommands(hookText) {
  const commands = [];
  for (const line of String(hookText).split(/\r?\n/)) {
    const words = commandWords(line);
    const at = words.indexOf('lane');
    if (at === -1 || words.length !== at + 3 || line.trim().startsWith('#')) continue;
    if (at > 0 && !['&&', '||', 'then', 'else', 'do'].includes(words[at - 1])) continue;
    commands.push(words[at + 2]);
  }
  return commands;
}

function slug(text) {
  const plain = text
    .replace(/^(?:pnpm|node) /, '')
    .replace(/(^|\s)scripts\//g, '$1')
    .replace(/\.mjs\b/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (plain.length <= MAX_ID_LENGTH) return plain;
  const digest = createHash('sha256').update(text).digest('hex').slice(0, 8);
  return `${plain.slice(0, MAX_ID_LENGTH - 9).replace(/-+$/, '')}-${digest}`;
}

/** A command's words with leading environment assignments dropped and per-run arguments cut. */
function identityWords(command) {
  const words = normalizedWords(command);
  while (words.length && ENV_ASSIGNMENT.test(words[0])) words.shift();
  const rest = normalizedWords(words.join(' '));
  const cut = rest.findIndex((word) => PER_RUN_ARGUMENT.test(word));
  const kept = cut === -1 ? rest : rest.slice(0, cut);
  while (kept.at(-1) === '--') kept.pop();
  return kept;
}

/**
 * A check's id and name. `pnpm <script>` is the script; a command equal to exactly one package
 * script's body is that script too, so `pnpm typecheck` and `pnpm exec tsc -b` share an id only
 * because `typecheck` is `tsc -b`. Anything else is its own words.
 */
export function checkIdentity(command, packageScripts) {
  const words = identityWords(command);
  if (words[0] === 'pnpm' && words.length === 2 && Object.hasOwn(packageScripts, words[1])) {
    return { key: `script:${words[1]}`, id: slug(words[1]), name: `pnpm ${words[1]}` };
  }
  const text = words.join(' ');
  const bodies = Object.entries(packageScripts).filter(([, body]) => normalizedWords(body).join(' ') === text);
  if (bodies.length === 1) {
    const [script] = bodies[0];
    return { key: `script:${script}`, id: slug(script), name: `pnpm ${script}` };
  }
  return { key: `command:${text}`, id: slug(text), name: text };
}

function isBuild(words) {
  if (words[0] === 'cargo' && words[1] === 'build') return true;
  return words[0] === 'pnpm' && /(?:^|:)build(?:[-:]|$)/.test(words[1] ?? '');
}

/** Each check a command line runs: its `&&` parts, builds left out. */
function checkParts(command) {
  return command.split(/\s&&\s/).map((part) => part.trim()).filter((part) => part && !isBuild(identityWords(part)));
}

async function defaultLaneChecks() {
  const plan = buildImpactPlan({ forceFull: true });
  const { rules } = await importCheckRules();
  const ruleCommands = [...rules.map((rule) => rule.command), ...PACKAGE_SCRIPT_CHECKS];
  return (lane, platform) => {
    const commands = [false, true].flatMap((prebuilt) =>
      commandsForLane({ lane, plan, base: 'BASE', shard: '1/1', eventName: 'pull_request', platform, prebuilt }));
    const rows = RULE_ROW_LANES.includes(lane) ? ruleCommands.filter((command) => commandLane(command) === lane) : [];
    // The runner drops these from gates, whether the full plan or a rule row asked: the size
    // check runs in its own lane, the macOS-only checks run only on macOS.
    const macosOnly = platform !== 'darwin' ? MACOS_ONLY_GATE_COMMANDS : [];
    const skipped = lane === 'gates' ? [PROGRAM_SIZE_COMMAND, ...macosOnly] : [];
    commands.push(...rows.filter((command) => !skipped.includes(command)));
    return [...new Set(commands)];
  };
}

/**
 * The file's content from its inputs. Throws on a `node scripts/…` call no entry covers, a table
 * row nothing calls, or two checks that would share an id.
 * @param {{ workflowTexts: Map<string, string>, hookTexts: Map<string, string>, packageScripts: Record<string, string>, laneChecks?: (lane: string, platform: string) => string[] }} input
 */
export async function generateCheckPrograms({ workflowTexts, hookTexts, packageScripts, laneChecks }) {
  const checksForLane = laneChecks ?? (await defaultLaneChecks());
  const checks = new Map();
  const declare = (identity) => {
    const known = checks.get(identity.id);
    if (known && known.key !== identity.key) {
      throw new Error(`two checks would share the id "${identity.id}": ${known.name} and ${identity.name}`);
    }
    checks.set(identity.id, identity);
    return identity.id;
  };
  const programs = new Map();
  const addProgram = (words, ids, source) => {
    const command = writtenCommand(words);
    const sorted = [...new Set(ids)].sort();
    const known = programs.get(command);
    if (known && known.checks.join() !== sorted.join()) {
      throw new Error(`"${command}" would map to two check lists (${source})`);
    }
    programs.set(command, { command, checks: sorted });
  };

  const calls = [];
  const builds = [];
  const shellTexts = [];
  for (const [path, text] of [...workflowTexts].sort(([a], [b]) => (a < b ? -1 : 1))) {
    let runs;
    try {
      runs = workflowRuns(text);
    } catch (error) {
      throw new Error(`${path} is not readable YAML: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    for (const run of runs) shellTexts.push([path, run.text]);
  }
  for (const [path, text] of [...hookTexts].sort(([a], [b]) => (a < b ? -1 : 1))) shellTexts.push([path, text]);
  for (const [path, text] of shellTexts) {
    for (const call of scriptCalls(text)) calls.push({ path, call, words: normalizedWords(call) });
    for (const call of packageScriptCalls(text)) {
      const words = normalizedWords(call);
      if (Object.hasOwn(packageScripts, words[1]) && isBuild(words.slice(0, 2))) builds.push({ path, script: words[1] });
    }
  }

  const runnerWords = normalizedWords(LANE_RUNNER);
  const platforms = lanePlatforms(workflowTexts);
  for (const { path, words } of calls) {
    const lane = laneOf(words);
    if (lane && !platforms.has(lane)) throw new Error(`${path}: lane ${lane} is called outside a workflow job, so it has no system`);
  }
  for (const [lane, platform] of platforms) {
    const ids = checksForLane(lane, platform).flatMap(checkParts).map((part) => declare(checkIdentity(part, packageScripts)));
    for (const shared of LANE_SHARED_CHECKS[lane] ?? []) ids.push(declare({ key: `listed:${shared.id}`, ...shared }));
    addProgram([...runnerWords, `--lane=${lane}`], ids, `lane ${lane}`);
  }

  const scriptChecks = new Map();
  for (const row of SCRIPT_PROGRAMS) {
    const words = normalizedWords(row.command);
    if (!calls.some((call) => isWordPrefix(words, call.words))) {
      throw new Error(`no workflow or hook calls "${row.command}"; remove its row from SCRIPT_PROGRAMS`);
    }
    const ids = row.runs === 'nothing'
      ? []
      : [declare(row.runs === 'itself' ? checkIdentity(row.command, packageScripts) : { key: `listed:${row.runs.id}`, ...row.runs })];
    scriptChecks.set(row.command, ids);
    addProgram(words, ids, 'SCRIPT_PROGRAMS');
  }

  for (const row of PACKAGE_SCRIPT_BUILDS) {
    if (!builds.some((build) => build.script === row.script)) {
      throw new Error(`no workflow or hook calls "pnpm ${row.script}"; remove its row from PACKAGE_SCRIPT_BUILDS`);
    }
    if (row.runs === 'nothing') addProgram(['pnpm', row.script], [], 'PACKAGE_SCRIPT_BUILDS');
  }
  const undecided = builds.filter((build) => !PACKAGE_SCRIPT_BUILDS.some((row) => row.script === build.script));
  if (undecided.length > 0) {
    throw new Error(
      `${undecided.length} package-script build(s) no row decides:\n${undecided.map(({ path, script }) => `  ${path}: pnpm ${script}`).join('\n')}\n`
      + 'Add each to PACKAGE_SCRIPT_BUILDS in scripts/ci/check-programs.mjs.',
    );
  }

  const longestEntry = (words) => [...programs.values()]
    .map((program) => ({ program, words: normalizedWords(program.command) }))
    .filter((entry) => isWordPrefix(entry.words, words))
    .sort((a, b) => b.words.length - a.words.length)[0];

  for (const wrapper of WRAPPERS) {
    const wrapperWords = normalizedWords(wrapper);
    for (const { path, words } of calls) {
      if (!isWordPrefix(wrapperWords, words)) continue;
      const split = words.indexOf('--', wrapperWords.length);
      const wrapped = split === -1 ? null : longestEntry(words.slice(split + 1));
      if (!wrapped) throw new Error(`${path}: "${words.join(' ')}" wraps no declared command after its "--"`);
      addProgram([...words.slice(0, split + 1), ...wrapped.words], wrapped.program.checks, path);
    }
  }

  for (const [path, text] of hookTexts) {
    for (const command of hookLaneCommands(text)) {
      if (command.startsWith('$')) continue;
      const listed = FILE_LIST_LANES.find((row) => isWordPrefix(normalizedWords(row.command), normalizedWords(command)));
      if (listed) {
        addProgram(normalizedWords(listed.command), [declare({ key: `listed:${listed.id}`, ...listed })], path);
        continue;
      }
      if (command.includes('$')) throw new Error(`${path}: lane "${command}" reads a value the hook computes; add a FILE_LIST_LANES row`);
      const ids = checkParts(command).map((part) => declare(checkIdentity(part, packageScripts)));
      addProgram(identityWords(command), ids, path);
    }
  }
  for (const row of FILE_LIST_LANES) {
    if (![...programs.keys()].includes(writtenCommand(normalizedWords(row.command)))) {
      throw new Error(`no hook lane runs "${row.command}"; remove its row from FILE_LIST_LANES`);
    }
  }

  const uncovered = calls.filter(({ words }) => !longestEntry(words));
  if (uncovered.length > 0) {
    throw new Error(
      `${uncovered.length} script call(s) no entry declares:\n${uncovered.map(({ path, call }) => `  ${path}: ${call}`).join('\n')}\n`
      + 'Add each script to SCRIPT_PROGRAMS in scripts/ci/check-programs.mjs with the checks it runs.',
    );
  }

  return renderCheckPrograms({ checks, programs });
}

const HEADER = [
  '# What each script a Git hook or CI workflow calls checks. Atlas reads this to tell which CI jobs',
  '# also run before a push; it runs nothing.',
  '# Generated by `pnpm ci:programs` from scripts/lib/check-rules/, the CI lanes and package.json.',
  '# Do not edit.',
].join('\n');

function renderCheckPrograms({ checks, programs }) {
  const sortedChecks = [...checks.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const { id, name } of sortedChecks) {
    if (!ID_PATTERN.test(id)) throw new Error(`check id "${id}" is not lowercase words joined by hyphens`);
    if (!name || name.length > MAX_NAME_LENGTH) throw new Error(`check "${id}" needs a name of 1 to ${MAX_NAME_LENGTH} characters`);
  }
  const normalized = new Map();
  for (const { command } of programs.values()) {
    const key = normalizedWords(command).join('\u0000');
    if (normalized.has(key)) throw new Error(`"${command}" and "${normalized.get(key)}" read as one command`);
    normalized.set(key, command);
  }
  const document = {
    version: 1,
    checks: Object.fromEntries(sortedChecks.map(({ id, name }) => [id, name])),
    programs: [...programs.values()].sort((a, b) => (a.command < b.command ? -1 : 1)),
  };
  return `${HEADER}\n${stringify(document, { lineWidth: 0 })}`;
}

export function readCheckProgramInputs(root = process.cwd()) {
  const workflowTexts = new Map(
    readdirSync(join(root, WORKFLOW_DIRECTORY))
      .filter((name) => /\.ya?ml$/.test(name))
      .map((name) => [`${WORKFLOW_DIRECTORY}/${name}`, readFileSync(join(root, WORKFLOW_DIRECTORY, name), 'utf8')]),
  );
  const hookTexts = new Map(HOOK_FILES.map((path) => [path, readFileSync(join(root, path), 'utf8')]));
  const packageScripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts ?? {};
  return { workflowTexts, hookTexts, packageScripts };
}

/** The first line where two texts differ, 1-based, or 0 when they are equal. */
export function firstDifferentLine(expected, actual) {
  if (expected === actual) return 0;
  const a = expected.split('\n');
  const b = actual.split('\n');
  const index = a.findIndex((line, at) => line !== b[at]);
  return (index === -1 ? a.length : index) + 1;
}

async function main(argv) {
  const check = argv.includes('--check');
  const root = process.cwd();
  const generated = await generateCheckPrograms(readCheckProgramInputs(root));
  const path = join(root, CHECK_PROGRAMS_PATH);
  if (!check) {
    writeFileSync(path, generated);
    process.stdout.write(`[ci-programs] wrote ${CHECK_PROGRAMS_PATH}\n`);
    return 0;
  }
  let committed = '';
  try {
    committed = readFileSync(path, 'utf8');
  } catch {
    // A missing file differs from every generated one.
  }
  const line = firstDifferentLine(generated, committed);
  if (line === 0) {
    process.stdout.write(`[ci-programs] ${CHECK_PROGRAMS_PATH} is current\n`);
    return 0;
  }
  process.stderr.write(`[ci-programs] ${CHECK_PROGRAMS_PATH} differs from its inputs at line ${line}; run pnpm ci:programs and commit the file.\n`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (error) => {
      process.stderr.write(`[ci-programs] ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
