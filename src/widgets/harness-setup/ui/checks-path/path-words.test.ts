import { describe, expect, it } from 'vitest';

import type { JobVerdict, WhenFact } from '../../model/checks-path/checks-path-types';
import { commandRowName, distinctLabels, listShown, readyOnly, runsOnLabel, verdictSentences, whenLines } from './path-words';

const say = (key: string, values: Record<string, string | number> = {}) =>
  Object.keys(values).length === 0 ? key : `${key}(${Object.entries(values).map(([name, value]) => `${name}=${value}`).join(';')})`;

function when(overrides: Partial<WhenFact> = {}): WhenFact {
  return { events: ['pull_request'], paths: [], pathsIgnore: [], branches: [], tags: [], byHand: false, ...overrides };
}

function verdict(overrides: Partial<JobVerdict> = {}): JobVerdict {
  return { mark: 'ciOnly', otherSystems: [], ciOnlyChecks: [], localChecks: [], unreadScripts: [], sameToolOtherArgs: [], ...overrides };
}

const check = (label: string) => ({ identity: `command:${label}`, label, tool: null });

describe('distinctLabels and listShown', () => {
  it('names a check once however often a job runs it', () => {
    expect(distinctLabels(['cargo clippy', 'cargo fmt', 'cargo clippy', 'cargo clippy'])).toEqual(['cargo clippy', 'cargo fmt']);
  });

  it('shows six entries and counts the rest until opened', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    expect(listShown(items, false)).toEqual({ shown: ['a', 'b', 'c', 'd', 'e', 'f'], more: 2 });
    expect(listShown(items, true)).toEqual({ shown: items, more: 0 });
    expect(listShown(items.slice(0, 6), false)).toEqual({ shown: items.slice(0, 6), more: 0 });
  });
});

describe('whenLines', () => {
  it('names the events, then up to two path filters and how many more', () => {
    expect(whenLines([when({ events: ['pull_request', 'merge_group'], paths: ['mcp/**', 'src-tauri/**', 'a', 'b'] })], say)).toEqual([
      'checks.path.event.pull_request, checks.path.event.merge_group',
      'checks.path.whenPaths(paths=checks.path.pathsMore(paths=mcp/, src-tauri/;count=2))',
    ]);
    expect(whenLines([when({ paths: ['docs/**'] })], say)[1]).toBe('checks.path.whenPaths(paths=docs/)');
  });

  it('names a push by its branches or tags, and adds by hand once', () => {
    expect(whenLines([when({ events: ['push'], branches: ['main'], byHand: true }), when({ events: ['release'] })], say)).toEqual([
      'checks.path.event.pushTo(branches=main), checks.path.event.release, checks.path.orByHand',
    ]);
    expect(whenLines([when({ events: ['push'], tags: ['v*'] })], say)).toEqual(['checks.path.event.pushTags(tags=v*)']);
  });

  it('writes an event Atlas has no name for as the file writes it', () => {
    expect(whenLines([when({ events: ['repository_dispatch'] })], say)).toEqual(['repository_dispatch']);
  });
});

describe('readyOnly', () => {
  it.each([
    "github.event_name != 'pull_request' || (github.event.pull_request.draft == false && !contains(github.event.pull_request.labels.*.name, 'landing-queue'))",
    "github.event.pull_request != null && github.event.pull_request.draft == false && !contains(github.event.pull_request.labels.*.name, 'landing-queue')",
    '${{ !github.event.pull_request.draft }}',
  ])('reads %s as waiting for a ready pull request', (condition) => {
    expect(readyOnly(condition)).toBe(true);
  });

  it.each([
    "needs.plan.outputs.lint == 'true' && (github.event_name != 'pull_request' || github.event.pull_request.draft == false)",
    "github.repository == 'owner/repo'",
  ])('keeps %s as a condition of its own', (condition) => {
    expect(readyOnly(condition)).toBe(false);
  });
});

describe('runsOnLabel', () => {
  it('names the system before the runner label', () => {
    expect(runsOnLabel('macos-15')).toBe('macOS (macos-15)');
    expect(runsOnLabel('windows-2022')).toBe('Windows (windows-2022)');
    expect(runsOnLabel('self-hosted')).toBe('self-hosted');
  });
});

describe('verdictSentences', () => {
  const keys = (sentences: ReturnType<typeof verdictSentences>) => sentences.map((sentence) => sentence.key);

  it('says what only CI runs, then what also runs before push', () => {
    const sentences = verdictSentences(
      verdict({ mark: 'partlyLocal', ciOnlyChecks: [check('pnpm knip'), check('pnpm knip')], localChecks: [{ ...check('pnpm typecheck'), where: 'pre-push' }] }),
      'macos',
    );
    expect(keys(sentences)).toEqual(['checks.path.ciOnlyWhy', 'checks.path.alsoLocal']);
    expect(sentences[0]!.list).toEqual({ name: 'commands', items: ['pnpm knip'] });
    expect(sentences[1]!.list).toEqual({ name: 'checks', items: ['pnpm typecheck'] });
  });

  it('names another system first, with this computer', () => {
    const sentences = verdictSentences(verdict({ otherSystems: ['windows-2022'], ciOnlyChecks: [check('cargo clippy')] }), 'macos');
    expect(sentences[0]).toMatchObject({ key: 'checks.path.otherSystem', values: { system: 'Windows', host: 'macOS' } });
  });

  it('names the hook that runs a local job first', () => {
    expect(verdictSentences(verdict({ mark: 'local', localChecks: [{ ...check('tsc'), where: 'pre-push' }] }), 'macos')).toEqual([
      { key: 'checks.path.localWhy', values: { hook: 'pre-push' }, list: null },
    ]);
  });

  it('says a script-only job runs scripts Atlas does not read, and notes a tool run with other arguments', () => {
    const sentences = verdictSentences(
      verdict({ mark: 'ciOnly', ciOnlyChecks: [check('cargo test')], unreadScripts: ['scripts/x.mjs'], sameToolOtherArgs: ['cargo test'] }),
      'macos',
    );
    expect(keys(sentences)).toEqual(['checks.path.ciOnlyWhy', 'checks.path.cantTellJob', 'checks.path.sameToolOtherArgs']);
  });
});

describe('commandRowName', () => {
  it('names a check script by the command a person types and keeps other names as read', () => {
    expect(commandRowName({ name: 'lint', checkScript: 'lint', tokens: ['pnpm', 'lint', '--', '--fix'], programLength: 2 })).toBe('pnpm lint');
    expect(commandRowName({ name: 'lint', checkScript: 'lint', tokens: ['npm', 'run', 'lint'], programLength: 3 })).toBe('npm run lint');
    expect(commandRowName({ name: 'lint', checkScript: 'lint', tokens: ['yarn', 'lint'], programLength: 2 })).toBe('yarn lint');
    expect(commandRowName({ name: 'fast-checks.mjs', checkScript: null, tokens: ['node', 'scripts/fast-checks.mjs'], programLength: 2 })).toBe('fast-checks.mjs');
  });
});
