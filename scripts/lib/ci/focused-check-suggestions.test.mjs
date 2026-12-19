import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

import { RUST_LINT_COMMAND, WINDOWS_RUST_LINT_COMMAND, isRustCrateTestCommand, rustCrateTestRow } from '../check-rules/desktop.mjs';
import { relatedMessagesCommand } from '../check-rules/i18n.mjs';
import { LAYOUT_PROGRAM_SWEEP } from '../check-rules/map-layout.mjs';
import { rules as SECURITY_RULES } from '../check-rules/security.mjs';

import {
  CHECK_RULES_DIRECTORY,
  composeCheckRules,
  formatFocusedCheckSuggestions,
  importCheckRules,
  normalizeChangedPath,
  suggestFocusedChecks,
} from './focused-check-suggestions.mjs';

const SOURCE_LANGUAGE_COMMAND = 'pnpm source:language';
const DEAD_CODE_COMMAND = 'pnpm knip';
const COMMENT_REFS_COMMAND = 'pnpm docs:comment-refs';
// Removing the last reader of a token or a message is a source change, so every source path gets it.
const UNREAD_COMMAND =
  'pnpm exec vitest run tests/contract/design-tokens/unread-token.contract.test.ts tests/contract/messages/unread-message-keys.contract.test.ts tests/contract/brand/unplayed-mascot-rows.contract.test.ts';

function commandNames(result) {
  return result.commands.map((row) => row.command);
}

// The source-language gate is intentionally cross-cutting. Domain-specific tests
// keep asserting their own exact ordering, while one dedicated test below owns
// the invariant that every supported source path adds this shared gate exactly once.
// Per-file lint of changed scripts, tests and packages applies to every such path, like the
// source-language scan, so domain assertions leave it out; its own test pins it.
const isScriptLint = (command) => command.startsWith('pnpm exec eslint --max-warnings 0 --no-warn-ignored ');

const SECURITY_COMMAND = SECURITY_RULES[0].command;
const TEST_HYGIENE_COMMAND = 'pnpm exec vitest run tests/contract/ci-gates/test-title-language.contract.test.ts';
const UNREAD_FIXTURES_COMMAND = 'pnpm exec vitest run tests/contract/ci-gates/unread-fixtures.contract.test.ts';
const LOAD_SAFETY_COMMAND = 'pnpm exec vitest run tests/contract/ci-gates/unit-test-load-safety.contract.test.ts';
const SHARED_CONTEXT_COMMAND = 'pnpm exec vitest run tests/contract/ci-gates/vitest-shared-context.contract.test.ts';
const CHILD_INPUT_COMMAND = 'pnpm exec vitest run tests/contract/ci-gates/child-process-input.contract.test.ts';
const IME_ENTER_GUARD_COMMAND = 'pnpm exec vitest run tests/contract/controls/ime-enter-guard.contract.test.ts';
const TOKEN_GATES_COMMAND =
  'pnpm exec vitest run tests/contract/design-tokens/undeclared-token-ref.contract.test.ts tests/contract/design-tokens/design-doc-token-integrity.contract.test.ts tests/contract/design-tokens/quaternary-ink-surface.contract.test.ts';

// Import-graph rows are facts about this repository's imports; one test below owns them.
function ruleCommands(result) {
  return result.commands.filter((row) => !row.importGraph).map((row) => row.command);
}

function domainCommands(result) {
  return ruleCommands(result).filter(
    (command) =>
      command !== SOURCE_LANGUAGE_COMMAND &&
      command !== COMMENT_REFS_COMMAND &&
      command !== DEAD_CODE_COMMAND &&
      command !== UNREAD_COMMAND &&
      command !== SECURITY_COMMAND &&
      command !== TEST_HYGIENE_COMMAND &&
      command !== UNREAD_FIXTURES_COMMAND &&
      command !== LOAD_SAFETY_COMMAND &&
      command !== SHARED_CONTEXT_COMMAND &&
      command !== CHILD_INPUT_COMMAND &&
      command !== IME_ENTER_GUARD_COMMAND &&
      !isScriptLint(command),
  );
}

describe('focused check suggestions', () => {
  it('asks for the unread token and message checks wherever a last reader can go', () => {
    const asked = (path) => commandNames(suggestFocusedChecks([path])).filter((command) => command === UNREAD_COMMAND).length;
    for (const path of ['src/shared/ui/logo/new-logo.tsx', 'src/shared/ui/logo/new-logo.module.css', 'app/styles/tokens.css', 'messages/ko/nav.json']) {
      assert.equal(asked(path), 1, path);
    }
    for (const path of ['src/shared/ui/logo/new-logo.test.tsx', 'docs/FEATURES.md']) assert.equal(asked(path), 0, path);
  });

  it('asks for the unread fixture check wherever a fixture or its last reader can change', () => {
    const isAsked = (path) => commandNames(suggestFocusedChecks([path])).includes(UNREAD_FIXTURES_COMMAND);
    for (const path of ['tests/fixtures/new-case.json', 'tests/contract/vault-data/new.contract.test.ts', 'scripts/lib/new.test.mjs', 'src-tauri/crates/map-model/tests/wire.rs', 'src-tauri/src/llm/chat/tests.rs']) {
      assert.equal(isAsked(path), true, path);
    }
    for (const path of ['src/shared/ui/logo/new-logo.tsx', 'docs/FEATURES.md']) assert.equal(isAsked(path), false, path);
  });

  it('routes shared skill procedures and recording guidance to their existing checks', () => {
    const subjects = [
      ['.agents/skills/ui-build/workflow.md', 'pnpm exec vitest run tests/contract/agent-instructions/design-build-recipe.contract.test.ts'],
      ['.agents/skills/ui-proof/guides/motion-verify.md', 'pnpm exec vitest run tests/contract/agent-instructions/design-build-recipe.contract.test.ts'],
      ['.agents/skills/ontology-bootstrap/workflow.md', 'pnpm test:dogfood:script-refs'],
    ];
    assert.ok(subjects.length > 0);
    for (const [path, command] of subjects) {
      assert.ok(existsSync(path), path);
      const commands = commandNames(suggestFocusedChecks([path]));
      assert.ok(commands.includes(command), `${path} -> ${command}`);
    }
  });
  it('covers construction registry, replay delegation and rendered guide consumers', () => {
    const subjects = [
      ['src-tauri/crates/mcp-server/surface/tools.json', 'pnpm docs:surface:check'],
      ['src-tauri/crates/mcp-server/surface/registry.json', 'pnpm docs:surface:check'],
      ['src-tauri/crates/mcp-server/surface/instructions.txt', 'pnpm dogfood:walk'],
      ['src-tauri/crates/mcp-server/surface/guides.json', 'pnpm dogfood:walk'],
      ['mcp/src/index.js', 'pnpm test:mcp:unit'],
      ['scripts/mcp/server-build/rebuild-after-pull.mjs', 'pnpm test:mcp:unit'],
      ['.claude/skills/ontology-field-trial/scripts/acp-replay.sh', 'pnpm exec vitest run tests/contract/agent-instructions/field-trial-replay-scripts.contract.test.ts'],
      ['scripts/lib/benchmark/construction-prompts.mjs', 'pnpm exec vitest run tests/contract/agent-instructions/field-trial-replay-scripts.contract.test.ts'],
      ['docs/guide/body-backed-construction.md', 'pnpm exec vitest run tests/contract/routes/guide-inbody-links.contract.test.ts'],
    ];
    assert.ok(subjects.length > 0);
    for (const [path, command] of subjects) {
      assert.ok(existsSync(path), path);
      assert.ok(commandNames(suggestFocusedChecks([path])).includes(command), `${path} -> ${command}`);
      assert.ok(commandNames(suggestFocusedChecks([], { deletedPaths: [path] })).includes(command), `deleted ${path} -> ${command}`);
    }
  });
  it('lints changed scripts, tests and packages that the full lint lane covers', () => {
    const lint = (paths) => commandNames(suggestFocusedChecks(paths)).find(isScriptLint);
    // A scripts-only change must still plan a lint, or a warning lands on main.
    assert.equal(
      lint(['scripts/landing/pr-land.test.mjs', 'tests/e2e/settle.ts', 'mcp/src/index.js']),
      'pnpm exec eslint --max-warnings 0 --no-warn-ignored scripts/landing/pr-land.test.mjs tests/e2e/settle.ts mcp/src/index.js',
    );
    assert.equal(lint(['src/shared/lib/cn.ts']), undefined, 'src and app keep their own lint command');
    assert.equal(lint(['docs/README.md']), undefined, 'non-code paths plan no lint');
  });

  it('normalizes paths for git and shell input', () => {
    assert.equal(normalizeChangedPath('./mcp\\scripts\\call-tool.mjs'), 'mcp/scripts/call-tool.mjs');
    assert.equal(normalizeChangedPath('  docs/ontology/project.md  '), 'docs/ontology/project.md');
  });

  it('suggests the narrow registration gate for source-checkout MCP templates', () => {
    const result = suggestFocusedChecks(['.mcp.json', '.mcp.json.example']);

    // `.mcp.json` is also what `agents:check` measures agent-brief MCP grants
    // against, so both gates are correct here.
    assert.deepEqual(domainCommands(result), ['pnpm test:mcp:registration', 'pnpm agents:check']);
    assert.deepEqual(result.escalations, []);
  });

  it('suggests docs-vault, docs contract and dogfood status for dogfood ontology docs', () => {
    const result = suggestFocusedChecks(['docs/ontology/capabilities/mcp-server.md']);

    assert.deepEqual(domainCommands(result), [
      'pnpm docs-vault:build',
      'pnpm exec vitest run tests/contract/vault-data/bundled-vault-budget.contract.test.ts',
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm test:mcp:docs',
      'pnpm vault:validate',
      'pnpm test:run tests/contract/copy/em-dash-ratchet.contract.test.ts',
      'pnpm test:run tests/contract/vault-data/vault-section-shape.contract.test.ts',
    ]);
  });

  it('suggests docs-vault freshness for any markdown doc indexed by the static docs vault', () => {
    const result = suggestFocusedChecks(['docs/FEATURES.md']);

    assert.deepEqual(domainCommands(result), [
      'pnpm docs-vault:build',
      'pnpm exec vitest run tests/contract/vault-data/bundled-vault-budget.contract.test.ts',
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm docs:meta && pnpm docs:move -- --check',
    ]);
  });

  it('suggests the living-document metadata gate for living docs only, never for frozen history or vault nodes', () => {
    const meta = 'pnpm docs:meta && pnpm docs:move -- --check';
    for (const living of ['docs/contracts/analysis-records.md', 'docs/features/map/canvas.md', 'docs/records/README.md', 'docs/.moved.json', 'scripts/lib/docs/doc-types.mjs']) {
      assert.ok(commandNames(suggestFocusedChecks([living])).includes(meta), living);
    }
    for (const frozen of ['docs/DECISIONS.md', 'docs/records/decisions/x.md', 'docs/ontology/capabilities/x.md', 'docs/audits/x.md']) {
      assert.ok(!commandNames(suggestFocusedChecks([frozen])).includes(meta), frozen);
    }
  });

  it('suggests the Markdown language gate for prose and for its implementation', () => {
    const prose = suggestFocusedChecks(['CONTRIBUTING.md']);
    assert.deepEqual(domainCommands(prose), [
      'pnpm docs:language',
      'pnpm docs:links',
    ]);

    const gate = suggestFocusedChecks([
      'scripts/quality/markdown-language/inventory.mjs',
      'scripts/quality/markdown-language/inventory.test.mjs',
    ]);
    assert.deepEqual(domainCommands(gate), [
      'pnpm exec node --test scripts/quality/markdown-language/inventory.test.mjs',
      'pnpm docs:language',
      'pnpm test:docs:language',
    ]);
  });

  it('suggests the source-comment language gate for every supported source family', () => {
    const result = suggestFocusedChecks([
      'src/shared/lib/example.ts',
      'src-tauri/src/example.rs',
      'app/globals.css',
      'public/example.html',
      '.github/workflows/checks.yml',
      '.claude/hooks/example.sh',
      '.env.example',
    ]);
    assert.equal(
      commandNames(result).filter((command) => command === SOURCE_LANGUAGE_COMMAND).length,
      1,
    );

    const gate = suggestFocusedChecks([
      'scripts/quality/source-language/source-paths.mjs',
      'scripts/quality/source-language/inventory.test.mjs',
    ]);
    assert.deepEqual(ruleCommands(gate).filter((command) => command !== DEAD_CODE_COMMAND && command !== COMMENT_REFS_COMMAND && command !== TEST_HYGIENE_COMMAND && command !== UNREAD_FIXTURES_COMMAND && command !== CHILD_INPUT_COMMAND && !isScriptLint(command)), [
      'pnpm exec node --test scripts/quality/source-language/inventory.test.mjs',
      SOURCE_LANGUAGE_COMMAND,
      'node --test scripts/ci/check-programs.test.mjs',
      'pnpm test:source:language',
      'pnpm design:ontology',
      'pnpm desktop:check',
    ]);

    assert.ok(!commandNames(suggestFocusedChecks(['messages/ko.json'])).includes(SOURCE_LANGUAGE_COMMAND));
  });

  it('checks comment citations when source or Markdown changes, once', () => {
    const CASES = [
      [['src/views/architecture/model/harness-anatomy.ts', 'docs/FEATURES.md'], 1],
      [['docs/FEATURES.md'], 1],
      [['messages/ko.json'], 0],
    ];
    for (const [paths, expected] of CASES) {
      assert.equal(commandNames(suggestFocusedChecks(paths)).filter((command) => command === COMMENT_REFS_COMMAND).length, expected, paths.join(', '));
    }
  });

  it('suggests the test-source ratchets once for every test source and never for other code', () => {
    const tests = [
      'src/shared/lib/cn.test.ts',
      'src/widgets/example/ui/Example.test.tsx',
      'tests/e2e/app-shell/rail-destinations.spec.ts',
      'tests/contract/ci-gates/test-title-language.contract.test.ts',
      'scripts/desktop/desktop-smoke.test.mjs',
      'mcp/scripts/call-tool.test.mjs',
    ];
    assert.equal(
      commandNames(suggestFocusedChecks(tests)).filter((command) => command === TEST_HYGIENE_COMMAND).length,
      1,
    );
    for (const path of tests) {
      assert.ok(commandNames(suggestFocusedChecks([path])).includes(TEST_HYGIENE_COMMAND), path);
    }
    for (const path of ['src/shared/lib/cn.ts', 'scripts/desktop/desktop-smoke.mjs', 'tests/e2e/settle.ts', 'app/globals.css']) {
      assert.ok(!commandNames(suggestFocusedChecks([path])).includes(TEST_HYGIENE_COMMAND), path);
    }
    // The load-safety gate reads the Vitest sources the unit suite runs, not browser specs or node:test files.
    const vitestSources = tests.slice(0, 2).concat('tests/contract/ci-gates/test-title-language.contract.test.ts');
    assert.equal(commandNames(suggestFocusedChecks(vitestSources)).filter((command) => command === LOAD_SAFETY_COMMAND).length, 1);
    for (const path of vitestSources) assert.ok(commandNames(suggestFocusedChecks([path])).includes(LOAD_SAFETY_COMMAND), path);
    for (const path of [...vitestSources, 'vitest.config.ts']) assert.ok(commandNames(suggestFocusedChecks([path])).includes(SHARED_CONTEXT_COMMAND), path);
    for (const path of ['tests/e2e/app-shell/rail-destinations.spec.ts', 'scripts/desktop/desktop-smoke.test.mjs', 'src/shared/lib/cn.ts']) {
      assert.ok(!commandNames(suggestFocusedChecks([path])).includes(LOAD_SAFETY_COMMAND), path);
    }
  });

  it('suggests the child-process input gate where a child process can be started, and not for product source', () => {
    const CASES = [
      [['scripts/web/build-unless-built.mjs', 'mcp/src/index.test.mjs', '.githooks/pre-push', '.claude/hooks/fast-sensor.sh', '.agents/check-instructions.mjs', 'tests/helpers/flat-layout.ts'], 1],
      [['src/shared/lib/cn.ts', 'app/globals.css', '.claude/rules/testing.md', 'mcp/README.md'], 0],
    ];
    for (const [paths, expected] of CASES) {
      for (const path of paths) {
        assert.equal(commandNames(suggestFocusedChecks([path])).filter((command) => command === CHILD_INPUT_COMMAND).length, expected, path);
      }
    }
  });

  it('suggests the dead-code analyzer once for every scope, manifest, and analyzer config', () => {
    const paths = [
      'src/shared/lib/example.ts',
      'scripts/quality/dead-code/check.mjs',
      'scripts/quality/dead-code/baseline.json',
      'scripts/quality/dead-code/exceptions.json',
      'mcp/src/index.js',
      'mcp/scripts/call-tool.mjs',
      'package.json',
      'package-lock.json',
      'pnpm-lock.yaml',
      'mcp/package.json',
      'tsconfig.json',
      'vitest.config.ts',
      'playwright.config.ts',
    ];

    for (const path of paths) {
      const count = commandNames(suggestFocusedChecks([path]))
        .filter((command) => command === DEAD_CODE_COMMAND).length;
      assert.equal(count, 1, `${path} must recommend ${DEAD_CODE_COMMAND} exactly once`);
    }
  });

  it('plans the IME Enter guard for TypeScript sources that the full contract suite misses', () => {
    const plans = (path) => commandNames(suggestFocusedChecks([path]));
    for (const path of ['src/shared/lib/example.ts', 'src/widgets/example/ui/use-example-keys.ts', 'src/app/routes/index.tsx']) {
      assert.equal(plans(path).filter((command) => command === IME_ENTER_GUARD_COMMAND).length, 1, path);
    }
    assert.ok(plans('src/widgets/example/ui/Example.tsx').includes('pnpm test:contracts'));
    assert.ok(!plans('src/shared/lib/example.test.ts').includes(IME_ENTER_GUARD_COMMAND));
  });

  it('suggests narrow vault tooling tests for vault helper scripts', () => {
    const result = suggestFocusedChecks([
      'scripts/docs-vault/build-docs-vault.mjs',
      'scripts/vault/validate-vault.mjs',
      'scripts/vault/audit-vault-paths.test.mjs',
      'scripts/vault/migrate-vault.mjs',
      'scripts/migrations/2026-05-04-trim-frontmatter-values.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/docs-vault/build-docs-vault.test.mjs',
      'pnpm exec node --test scripts/vault/validate-vault-script.test.mjs',
      'pnpm exec node --test scripts/vault/audit-vault-paths.test.mjs',
      'pnpm test:docs-vault',
      'pnpm test:vault:validate',
      'pnpm test:vault:audit',
      // The generator decides the shape of the bundled vault data, so the desktop static budget
      // measurement is suggested with it.
      'pnpm build:unless-built && pnpm desktop:perf',
      'pnpm test:vault:migrate',
      'pnpm vault:migrate --list',
      'pnpm test:contracts',
    ]);
  });

  it('suggests the desktop static budget measurement when bundled vault data changes', () => {
    const result = suggestFocusedChecks([
      'src/entities/docs-vault/data/gateway-content.json',
    ]);

    assert.ok(
      result.commands.some((row) => row.command === 'pnpm build:unless-built && pnpm desktop:perf'),
      'bundled vault data must trigger the desktop budget measurement',
    );
  });

  it('suggests direct locale message validation before the package shortcut', () => {
    const result = suggestFocusedChecks(['scripts/i18n/validate-messages.test.mjs']);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/i18n/validate-messages.test.mjs',
      'pnpm test:i18n:messages',
    ]);
  });

  it('suggests the executable frontmatter-example gate for public guide changes', () => {
    const result = suggestFocusedChecks(['docs/guide/relations.md']);

    assert.deepEqual(domainCommands(result), [
      'pnpm docs-vault:build',
      'pnpm exec vitest run tests/contract/vault-data/bundled-vault-budget.contract.test.ts',
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm docs:meta && pnpm docs:move -- --check',
      'pnpm test:guide-examples',
      'pnpm exec vitest run tests/contract/routes/guide-inbody-links.contract.test.ts',
      'pnpm exec vitest run tests/contract/routes/gateway-routes.contract.test.ts',
      'pnpm test:run tests/contract/copy/em-dash-ratchet.contract.test.ts',
    ]);
  });

  it('runs the chapter, link and copy contracts when only a translated guide chapter changes', () => {
    const result = suggestFocusedChecks(['docs-i18n/guide/ko/relations.md']);

    assert.deepEqual(domainCommands(result), [
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm exec vitest run tests/contract/routes/guide-inbody-links.contract.test.ts',
      'pnpm exec vitest run tests/contract/routes/gateway-routes.contract.test.ts',
      'pnpm test:run tests/contract/copy/em-dash-ratchet.contract.test.ts',
    ]);
  });

  it('suggests the offline guide-example gate for the external judgment probe', () => {
    for (const path of ['examples/external-judgment/probe.mjs', 'examples/external-judgment/probe.test.mjs']) {
      assert.ok(commandNames(suggestFocusedChecks([path])).includes('pnpm test:guide-examples'), path);
    }
  });

  it('suggests cross-package contracts for parser and validator-table drift', () => {
    const result = suggestFocusedChecks([
      'src/shared/lib/vault-document/heading-anchor.ts',
      'tests/fixtures/validate-vault-cases.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec eslint --max-warnings 0 src/shared/lib/vault-document/heading-anchor.ts',
      'pnpm test:contracts',
      'pnpm typecheck',
    ]);
  });

  it('routes a Harness screen change through its rendered views', () => {
    const result = suggestFocusedChecks(['src/views/architecture/ui/HarnessPage.tsx']);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec eslint --max-warnings 0 src/views/architecture/ui/HarnessPage.tsx',
      'pnpm exec playwright test tests/e2e/harness/harness-tab.spec.ts',
      'pnpm test:contracts',
      'pnpm typecheck',
    ]);
  });

  it('suggests narrow dogfood helper tests before broader dogfood gates', () => {
    const result = suggestFocusedChecks([
      'scripts/lib/dogfood-walk/dogfood-args.mjs',
      'scripts/dogfood/dogfood-status.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/lib/dogfood-walk/dogfood-args.test.mjs',
      'pnpm exec node --test scripts/dogfood/dogfood-status.test.mjs',
      'pnpm test:dogfood:args',
      'pnpm test:dogfood:status',
      'pnpm test:mcp:maintenance',
      'pnpm vault:validate',
    ]);
  });

  it('suggests direct script helper unit tests before broader script-ref gates', () => {
    const result = suggestFocusedChecks([
      'scripts/ci/run-focused-node-test.mjs',
      'scripts/ci/run-focused-node-test.test.mjs',
      'scripts/lib/ci/focused-check-suggestions.mjs',
      'scripts/lib/pnpm-script-refs.mjs',
      'scripts/lib/ci/test-name-pattern.mjs',
      'scripts/lib/ci/test-name-pattern.test.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm test:ci:impact',
      'node --test scripts/ci/check-programs.test.mjs',
      'pnpm exec node --test scripts/ci/run-focused-node-test.test.mjs',
      'pnpm exec node --test scripts/lib/ci/focused-check-suggestions.test.mjs',
      'pnpm exec node --test scripts/lib/pnpm-script-refs.test.mjs',
      'pnpm exec node --test scripts/lib/ci/test-name-pattern.test.mjs',
      'pnpm test:dogfood:script-refs',
      'pnpm test:checks:changed',
    ]);
    assert.deepEqual(
      result.commands.find(
        (row) => row.command === 'pnpm exec node --test scripts/ci/run-focused-node-test.test.mjs',
      )?.paths,
      [
      'scripts/ci/run-focused-node-test.mjs',
      'scripts/ci/run-focused-node-test.test.mjs',
      ],
    );
    assert.deepEqual(
      result.commands.find(
        (row) => row.command === 'pnpm exec node --test scripts/lib/ci/test-name-pattern.test.mjs',
      )?.paths,
      [
      'scripts/lib/ci/test-name-pattern.mjs',
      'scripts/lib/ci/test-name-pattern.test.mjs',
      ],
    );
  });

  it('suggests script-reference checks when dogfood help text changes', () => {
    const result = suggestFocusedChecks(['scripts/dogfood/dogfood-mcp-walk.mjs']);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/dogfood/dogfood-mcp-walk.test.mjs',
      'pnpm test:dogfood:script-refs',
      'pnpm test:mcp:dogfood:timeout',
      'pnpm test:mcp:dogfood',
      'pnpm vault:validate',
    ]);
  });

  it('suggests agent hook tests for Claude Code and Codex hook wiring changes', () => {
    const result = suggestFocusedChecks([
      '.claude/settings.json',
      '.claude/hooks/block-npm-publish.sh',
      '.claude/hooks/inject-ontology-summary.sh',
      '.codex/hooks.json',
      '.codex/hooks/block-npm-publish.sh',
      '.codex/hooks/inject-ontology-summary.sh',
      'scripts/harness/claude-hooks.test.mjs',
    ]);

    // Every path here is also inventoried by `agent-files`, and `.claude/settings.json`
    // carries the `permissions.deny` rules the secret-read guard derives from
    // `.gitignore`, so all three gates apply.
    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/harness/claude-hooks.test.mjs',
      'pnpm test:claude:hooks',
      'pnpm agents:check',
      'pnpm exec vitest run tests/contract/harness/agent-files.contract.test.ts tests/contract/agent-instructions/nested-agents-pointers.contract.test.ts tests/contract/agent-instructions/skill-routing.contract.test.ts tests/contract/agent-instructions/rules-path-scope.contract.test.ts tests/contract/security/secret-read-guard.contract.test.ts tests/contract/ci-gates/node-test-reachability.contract.test.ts tests/contract/agent-instructions/agent-file-citations.contract.test.ts',
    ]);
  });

  it('routes the GitHub Pages deploy workflow to the desktop readiness contract', () => {
    const result = suggestFocusedChecks(['.github/workflows/deploy-pages.yml']);

    const commands = domainCommands(result);
    assert.ok(commands.includes('pnpm test:desktop:check'));
    assert.doesNotMatch(commands.join(' '), /firebase|bundle:check/i);
  });

  it('routes installed-app WebView verifier changes to the desktop contract suite', () => {
    const result = suggestFocusedChecks([
      'scripts/verify-macos/verify-macos-app-launch.mjs',
      'scripts/verify-macos/verify-macos-app-launch.payload-contract.test.mjs',
      'scripts/lib/verify-macos/payload-contract.mjs',
    ]);

    assert.ok(
      result.commands.some((row) => row.command === 'pnpm test:desktop:check'),
      'WebView verifier changes must run the suite that includes its payload contract',
    );
  });

  it('routes an installed-app DOM probe change to the suite that evaluates the probe', () => {
    const result = suggestFocusedChecks(['src-tauri/src/webview_verify/dom_marker_probe.js']);

    assert.ok(
      result.commands.some((row) => row.command === 'pnpm test:desktop:check'),
      'a DOM probe edit must run the payload contract that reads the probe',
    );
  });

  it('routes every ACP launch-boundary input to the registry compatibility gate', () => {
    const subjects = [
      'scripts/registry-snapshots/build-acp-registry.mjs',
      'scripts/registry-snapshots/build-acp-registry.test.mjs',
      'src-tauri/src/acp-registry.json',
      'src-tauri/src/acp.rs',
      'src-tauri/src/acp/isolation.rs',
      'src-tauri/src/acp/launch/runtime_environment/tests.rs',
      '.github/workflows/release-macos.yml',
    ];
    assert.ok(subjects.length > 0, 'the ACP launch-boundary subject inventory must not be empty');
    for (const subject of subjects) {
      assert.ok(
        commandNames(suggestFocusedChecks([subject])).includes('pnpm acp:registry:check'),
        `${subject} must recommend the ACP registry compatibility gate`,
      );
    }
    assert.ok(
      !commandNames(suggestFocusedChecks(['src/views/home/ui/HomePage.tsx'])).includes(
        'pnpm acp:registry:check',
      ),
      'an unrelated screen must not trigger a network registry scan',
    );
  });

  it('suggests desktop readiness checks for macOS desktop distribution files', () => {
    const result = suggestFocusedChecks([
      'scripts/desktop/check-desktop-readiness.mjs',
      'scripts/desktop/check-desktop-readiness.test.mjs',
      'scripts/desktop/desktop-doctor.mjs',
      'scripts/desktop/desktop-doctor.test.mjs',
      'scripts/desktop/desktop-smoke.mjs',
      'scripts/desktop/desktop-smoke.test.mjs',
      'scripts/verify-macos/verify-macos-dmg.mjs',
      'scripts/verify-macos/verify-macos-install-smoke.mjs',
      'scripts/lib/macos-artifact/macos-dmg-layout.mjs',
      'scripts/lib/desktop-release/redact-command.mjs',
      'scripts/download/check-macos-download-release.mjs',
      'docs/DESKTOP-MACOS.md',
      'src/shared/lib/vault-folder/native-vault/tauri-vault-handle.ts',
      'src/shared/lib/vault-folder/native-vault/tauri-vault-handle.test.ts',
      'src/views/root-entry/ui/RootEntryPage.tsx',
      'src/views/root-entry/ui/RootEntryPage.test.tsx',
      'src/views/docs-vault/lib/persistence.ts',
      'src/views/docs-vault/ui/DocsVaultPage.tsx',
      'src/widgets/app-settings-menu/ui/AppSettingsMenu.tsx',
      'src-tauri/src/lib.rs',
      'src-tauri/tauri.conf.json',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/desktop/check-desktop-readiness.test.mjs',
      'pnpm exec node --test scripts/desktop/desktop-doctor.test.mjs',
      'pnpm exec node --test scripts/desktop/desktop-smoke.test.mjs',
      'pnpm exec node --test scripts/verify-macos/verify-macos-install-smoke.test.mjs',
      'pnpm exec node --test scripts/lib/macos-artifact/macos-dmg-layout.test.mjs',
      'pnpm exec node --test scripts/lib/desktop-release/redact-command.test.mjs',
      'pnpm exec eslint --max-warnings 0 src/shared/lib/vault-folder/native-vault/tauri-vault-handle.ts src/shared/lib/vault-folder/native-vault/tauri-vault-handle.test.ts ' +
        'src/views/root-entry/ui/RootEntryPage.tsx src/views/root-entry/ui/RootEntryPage.test.tsx ' +
        'src/views/docs-vault/lib/persistence.ts src/views/docs-vault/ui/DocsVaultPage.tsx ' +
        'src/widgets/app-settings-menu/ui/AppSettingsMenu.tsx',
      'pnpm exec vitest run src/shared/lib/vault-folder/native-vault/tauri-vault-handle.test.ts',
      'pnpm exec vitest run src/views/root-entry/ui/RootEntryPage.test.tsx',
      'pnpm docs-vault:build',
      'pnpm exec vitest run tests/contract/vault-data/bundled-vault-budget.contract.test.ts',
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm docs:meta && pnpm docs:move -- --check',
      'pnpm test:desktop:check',
      'pnpm test:desktop:runtime',
      'pnpm test:desktop:bridge',
      RUST_LINT_COMMAND,
      WINDOWS_RUST_LINT_COMMAND,
      'pnpm exec vitest run tests/contract/ci-gates/rust-doc-tests.contract.test.ts tests/contract/ci-gates/unread-rust-code.contract.test.ts',
      'pnpm desktop:check',
      'pnpm test:contracts',
      // This set includes `src/views/docs-vault/**`, so the docs e2e comes with it.
      'pnpm exec playwright test tests/e2e/library/docs/docs-deeplink.spec.ts ' +
        'tests/e2e/design-audits/document-scroll-lock.spec.ts',
      // A desktop change does not verify the web, which is unattended, so the smoke test is suggested in
      // the same set.
      'pnpm exec playwright test tests/e2e/web-surface-smoke.spec.ts',
      'pnpm typecheck',
    ]);
    assert.deepEqual(result.commands[0].paths, [
      'scripts/desktop/check-desktop-readiness.mjs',
      'scripts/desktop/check-desktop-readiness.test.mjs',
    ]);
  });

  it('routes the docs vault page modules to the desktop readiness gate', () => {
    for (const path of [
      'src/views/docs-vault/ui/DocsVaultHeader.tsx',
      'src/views/docs-vault/ui/DocsVaultDocumentPane.tsx',
      'src/views/docs-vault/ui/DocsVaultSidebar.tsx',
      'src/views/docs-vault/model/use-docs-vault-folder.tsx',
      'src/views/docs-vault/model/use-doc-write-actions.ts',
    ]) {
      assert.ok(
        domainCommands(suggestFocusedChecks([path])).includes('pnpm desktop:check'),
        path,
      );
    }
  });

  it('runs the native bridge tests for code split out of the crate root', () => {
    for (const path of ['src-tauri/src/vault/write.rs', 'src-tauri/src/webview_verify/mod.rs']) {
      assert.ok(commandNames(suggestFocusedChecks([path])).includes('pnpm test:desktop:bridge'), path);
    }
  });

  it('runs the native bridge tests, the readiness check and the security contracts for every native vault bridge file', () => {
    const folder = 'src/shared/lib/vault-folder/native-vault';
    for (const name of ['tauri-vault-files', 'tauri-library-sources', 'tauri-audit-source']) {
      const path = `${folder}/${name}.ts`;
      assert.ok(existsSync(path), path);
      const suggested = suggestFocusedChecks([path]);
      assert.ok(commandNames(suggested).includes('pnpm test:desktop:bridge'), path);
      assert.ok(commandNames(suggested).includes('pnpm desktop:check'), path);
      assert.ok(commandNames(suggested).includes(SECURITY_COMMAND), path);
    }
  });

  it('names the Rust lint for Rust and Cargo changes, and for nothing else under src-tauri', () => {
    for (const path of [
      'src-tauri/src/lib.rs',
      'src-tauri/src/git/briefing/tests.rs',
      'src-tauri/build.rs',
      'src-tauri/Cargo.toml',
      'src-tauri/Cargo.lock',
      'src-tauri/clippy.toml',
      'rust-toolchain.toml',
      'src-tauri/crates/vault-index/Cargo.toml',
      'src-tauri/crates/vault-index/src/lib.rs',
      'src-tauri/crates/vault-index/tests/index.rs',
    ]) {
      assert.ok(commandNames(suggestFocusedChecks([path])).includes(RUST_LINT_COMMAND), path);
    }
    for (const path of ['src-tauri/tauri.conf.json', 'src-tauri/capabilities/default.json', 'src/features/map/ui/Map.tsx']) {
      assert.ok(!commandNames(suggestFocusedChecks([path])).includes(RUST_LINT_COMMAND), path);
    }
    assert.match(RUST_LINT_COMMAND, /cargo clippy .* -- -D warnings && cargo fmt .* --check$/);
  });

  it('names the Windows Rust lint for every Rust change, not only files with an OS branch, and for its own inputs', () => {
    for (const path of [
      // A Windows-only branch, a Unix-only test helper, and a file with no OS branch whose helper
      // only `cfg(unix)` callers may use: each can fail CI's Windows lint.
      'src-tauri/crates/confined-files/src/source_probes.rs',
      'src-tauri/crates/mcp-server/tests/vault_integrity.rs',
      'src-tauri/crates/vault-index/src/lib.rs',
      'src-tauri/src/acp/session.rs',
      'src-tauri/build.rs',
      'src-tauri/Cargo.lock',
      'src-tauri/clippy.toml',
      'rust-toolchain.toml',
      'scripts/ci/lint-rust-windows.mjs',
      'scripts/ci/windows-c-stand-in.mjs',
      'scripts/ci/rust-test-crates.mjs',
    ]) {
      assert.ok(commandNames(suggestFocusedChecks([path])).includes(WINDOWS_RUST_LINT_COMMAND), path);
    }
    for (const path of ['src-tauri/tauri.conf.json', 'src-tauri/crates/vault-index/README.md', 'src/features/map/ui/Map.tsx']) {
      assert.ok(!commandNames(suggestFocusedChecks([path])).includes(WINDOWS_RUST_LINT_COMMAND), path);
    }
    const names = commandNames(suggestFocusedChecks(['src-tauri/src/lib.rs']));
    assert.equal(names.indexOf(WINDOWS_RUST_LINT_COMMAND), names.indexOf(RUST_LINT_COMMAND) + 1, 'the Windows lint follows the host lint');
  });

  it('runs the tests of each changed crate, which clippy only compiles', () => {
    const crateTests = (paths) => commandNames(suggestFocusedChecks(paths)).filter(isRustCrateTestCommand);
    assert.deepEqual(crateTests(['src-tauri/crates/ontology-graph/src/graph_recompiler.rs']), [
      'pnpm rust:test -p ontology-graph',
    ]);
    assert.deepEqual(crateTests(['src-tauri/crates/vault-index/tests/index.rs', 'src-tauri/crates/answer-format/Cargo.toml']), [
      'pnpm rust:test -p answer-format -p vault-index',
    ]);
    assert.deepEqual(crateTests(['src-tauri/src/git/briefing/tests.rs']), [
      'pnpm mcp:build-binary && pnpm rust:test -p ontology-atlas',
    ], 'the app builds the MCP sidecar first');
    for (const path of ['src-tauri/crates/vault-index/README.md', 'src-tauri/crates/vault-index/clippy.toml', 'src-tauri/tauri.conf.json', 'src/shared/lib/cn.ts']) {
      assert.deepEqual(crateTests([path]), [], path);
    }
    assert.ok(
      crateTests(['src-tauri/src/vault/write.rs']).length === 0,
      'test:desktop:bridge already runs every crate',
    );
    const manifests = { 'src-tauri/crates/folder/Cargo.toml': '[package]\nname = "declared-name"\n' };
    const readManifest = (path) => {
      if (!(path in manifests)) throw new Error('missing');
      return manifests[path];
    };
    assert.equal(rustCrateTestRow(['src-tauri/crates/folder/src/lib.rs'], { readManifest }).command, 'pnpm rust:test -p declared-name');
    assert.equal(rustCrateTestRow(['src-tauri/crates/removed/src/lib.rs'], { readManifest }), null, 'a removed crate has nothing to test');
  });

  it('reruns every Vitest file that lays the map out when a crate the layout program is built from changes', () => {
    // CI's planner takes the same row from the same rule file, so a Rust-only change runs these locally too.
    const sweeps = (paths) => commandNames(suggestFocusedChecks(paths)).includes(LAYOUT_PROGRAM_SWEEP);
    for (const path of [
      'src-tauri/crates/map-layout/src/cluster.rs',
      'src-tauri/crates/map-layout/Cargo.toml',
      'src-tauri/crates/site-data/src/layout.rs',
    ]) {
      assert.ok(sweeps([path]), path);
    }
    for (const path of ['src-tauri/crates/vault-index/src/lib.rs', 'src-tauri/src/lib.rs', 'src/shared/lib/cn.ts']) {
      assert.ok(!sweeps([path]), path);
    }
  });

  it('runs the tests of a crate whose Rust names a changed file, as a shared case table', () => {
    const crateTests = (paths) => commandNames(suggestFocusedChecks(paths)).filter(isRustCrateTestCommand);
    assert.deepEqual(crateTests(['tests/fixtures/project-graph-hash-cases.json']), [
      'pnpm rust:test -p project-source',
    ]);
    assert.deepEqual(crateTests(['tests/fixtures/frontmatter-cases.json']), [
      'pnpm rust:test -p vault-document',
    ]);
    assert.deepEqual(
      crateTests(['src/features/map/ui/Map.tsx']),
      [],
      'a folder a Rust literal names (`src/features`) selects no crate',
    );
  });

  it('points the Agents destination at the two e2e specs that drive it', () => {
    /*
     * Without this rule none of these files suggests a Playwright spec, while
     * `agent-dock-interaction.spec.ts` drives the rail and the tab strip. Delete the rule and this
     * goes red.
     */
    const command =
      'pnpm exec playwright test tests/e2e/agents/agent-dock-interaction.spec.ts tests/e2e/web-surface-smoke.spec.ts';
    for (const path of [
      'src/views/agents/ui/AgentsPage.tsx',
      'src/views/agents/ui/mcp/FolderServer.tsx',
      'src/app/agents-workspace/index.tsx',
      'src/features/mcp-connectors/ui/ConnectorsPanel.tsx',
      'src/widgets/app-settings-menu/ui/agent-setup/AgentSetupSection.tsx',
    ]) {
      assert.ok(
        domainCommands(suggestFocusedChecks([path])).includes(command),
        `${path} suggested no e2e for the Agents destination`,
      );
    }
  });

  it('points every download page section and its release controls at the scroll-budget and stillness specs', () => {
    for (const file of [
      'src/views/download/ui/DownloadPage.tsx',
      'src/views/download/ui/hero/HeroSection.tsx',
      'src/views/download/ui/store/StoreCommit.tsx',
      'src/views/download/ui/MapSteps.tsx',
      'src/views/download/ui/LeavesSection.tsx',
      'src/views/download/ui/ClosingSection.tsx',
      'src/views/download/ui/release/DownloadActions.tsx',
      'src/views/download/ui/release/TrustLine.tsx',
      'app/styles/gateway.css',
    ]) {
      const commands = domainCommands(suggestFocusedChecks([file]));
      assert.ok(commands.includes('pnpm exec playwright test tests/e2e/gateway/download-scroll-budget.spec.ts'), file);
      assert.ok(commands.includes('pnpm exec playwright test tests/e2e/gateway/download-still.spec.ts'), file);
    }
  });

  it('points folder-switch and download-hero changes at the leak specs that measure them', () => {
    const cases = [
      ['src/entities/vault-session/model/local-vault/use-local-vault.ts', 'tests/e2e/vault-session/vault-switch-release.spec.ts'],
      ['src/entities/vault-session/model/local-vault/use-vault-choice.ts', 'tests/e2e/vault-session/vault-switch-release.spec.ts'],
      ['src/entities/vault-session/model/local-vault/use-vault-doc-writes.ts', 'tests/e2e/vault-session/vault-switch-release.spec.ts'],
      ['src/entities/vault-session/model/local-vault/use-local-vault.ts', 'tests/e2e/web-surface-smoke.spec.ts'],
      ['src/entities/vault-session/model/local-vault/vault-sidecars.ts', 'tests/e2e/web-surface-smoke.spec.ts'],
      ['src/features/vault-switch/ui/VaultSwitchChip.tsx', 'tests/e2e/vault-session/vault-switch-release.spec.ts'],
      ['src/features/vault-ontology/ui/OntologyLiveBaselineInit.tsx', 'tests/e2e/first-run/example-folder.spec.ts'],
      ['src/views/home/model/trail/session-trail-store.ts', 'tests/e2e/vault-session/vault-switch-release.spec.ts'],
      ['src/widgets/ontology-map/ui/camera/use-topology-camera-navigation.ts', 'tests/e2e/vault-session/vault-switch-release.spec.ts'],
      ['src/widgets/ontology-map/ui/camera/use-topology-overview-navigation.ts', 'tests/e2e/vault-session/vault-switch-release.spec.ts'],
      ['src/widgets/ontology-map/ui/camera/use-topology-viewport-lifecycle.ts', 'tests/e2e/vault-session/vault-switch-release.spec.ts'],
    ];
    for (const [path, spec] of cases) {
      assert.ok(existsSync(path), `${path} moved; move its mapping with it`);
      assert.ok(commandNames(suggestFocusedChecks([path])).includes(`pnpm exec playwright test ${spec}`), `${path} → ${spec}`);
    }
  });

  it('points every Flat name admission file at the star-motion spec that measures names in motion', () => {
    const command = 'pnpm exec playwright test tests/e2e/map/flat-graph/map-flat-graph-star-motion.spec.ts';
    for (const path of [
      'src/widgets/ontology-map/flat-graph/names.ts',
      'src/widgets/ontology-map/flat-graph/names/admit.ts',
      'src/widgets/ontology-map/flat-graph/names/sides.ts',
    ]) {
      assert.ok(existsSync(path), `${path} moved; move its mapping with it`);
      assert.ok(commandNames(suggestFocusedChecks([path])).includes(command), path);
    }
    assert.ok(!commandNames(suggestFocusedChecks(['src/widgets/ontology-map/flat-graph/names/zoom-step.test.ts'])).includes(command));
  });

  it('routes the vault session files the desktop readiness gate reads to that gate', () => {
    for (const path of ['src/entities/vault-session/model/local-vault/use-vault-choice.ts', 'src/entities/vault-session/model/local-vault/vault-sidecars.ts']) {
      assert.ok(existsSync(path), `${path} moved; move its mapping with it`);
      assert.ok(domainCommands(suggestFocusedChecks([path])).includes('pnpm desktop:check'), path);
    }
  });

  it('suggests the web surface smoke when a desktop capability bridge changes', () => {
    const result = suggestFocusedChecks(['src/shared/lib/llm-connection/tauri-secrets.ts']);

    const commands = domainCommands(result);
    assert.ok(commands.includes('pnpm exec playwright test tests/e2e/web-surface-smoke.spec.ts'));
  });

  it('suggests ontology design guard checks when the design surface guard changes', () => {
    const result = suggestFocusedChecks([
      'scripts/design/check-ontology-design-surface.mjs',
      'scripts/design/check-ontology-design-surface.test.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/design/check-ontology-design-surface.test.mjs',
      'pnpm design:ontology',
    ]);
    assert.deepEqual(result.commands[0].paths, [
      'scripts/design/check-ontology-design-surface.mjs',
      'scripts/design/check-ontology-design-surface.test.mjs',
    ]);
  });

  it('suggests the build gates when the bundler configuration changes', () => {
    const result = suggestFocusedChecks(['vite.config.ts']);

    assert.deepEqual(domainCommands(result), [
      'pnpm desktop:check',
      'pnpm typecheck',
      'pnpm build:unless-built',
    ]);
  });

  /*
   * The shell renders above every page's `Suspense` boundary, so a hook that defers to the client
   * there breaks the prerender of routes it never touched; only a real export catches it. The rule
   * is narrow in both directions because `pnpm build` is the slowest command the advisor recommends.
   */
  it('suggests a real export when the app shell changes, and not for an ordinary page', () => {
    const shell = suggestFocusedChecks(['src/app/providers/AppShell.tsx']);
    assert.ok(
      shell.commands.some((row) => row.command === 'pnpm build:unless-built'),
      'a shell change must ask for a real static export',
    );

    const page = suggestFocusedChecks(['src/views/agents/ui/AgentsPage.tsx']);
    assert.ok(
      !page.commands.some((row) => row.command === 'pnpm build:unless-built'),
      'an ordinary page must not drag the slowest command in the advisor with it',
    );
  });

  it('suggests lint, contracts, and the a11y ratchets for route modules', () => {
    const result = suggestFocusedChecks([
      'src/app/routes/__root.tsx',
      'src/app/routes/index.tsx',
      'src/app/routes/docs.tsx',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec eslint --max-warnings 0 src/app/routes/__root.tsx src/app/routes/index.tsx src/app/routes/docs.tsx',
      'pnpm test:contracts',
      'pnpm typecheck',
      'pnpm exec playwright test tests/e2e/design-audits/a11y-ratchet.spec.ts tests/e2e/design-audits/contrast-ratchet.spec.ts',
      'pnpm decisions:check',
    ]);
  });

  // `checks:changed -- --run` hands each command to `/bin/sh`, where a dynamic route segment's `$` and a
  // parenthesis are syntax: every command naming one must quote it, or the run stops before any check.
  it('quotes a dynamic-segment path so the shell runs every command that names it', () => {
    const group = 'src/app/routes/$locale/_site/download.tsx';
    const result = suggestFocusedChecks([group, 'tests/e2e/gateway/(probe).spec.ts', 'src/i18n/(probe).test.ts']);
    const naming = result.commands.filter((row) => row.command.includes('$locale') || row.command.includes('(probe)'));
    assert.ok(naming.length >= 3, `expected the lint, related and direct-test rows, got ${naming.length}`);
    for (const { command } of naming) {
      const parsed = spawnSync('sh', ['-n', '-c', command], { encoding: 'utf8' });
      assert.equal(parsed.status, 0, `${command}\n${parsed.stderr}`);
    }
    assert.ok(naming.some((row) => row.command.includes(`'${group}'`)));
  });

  // A new view file plus a new route must suggest the lint carrying the design spec, the contracts
  // that classify routes, and the two ratchets that measure, not only `pnpm typecheck`.
  it('suggests the design and a11y gates for a brand-new view and route', () => {
    const result = suggestFocusedChecks([
      'src/views/brand-new-surface/ui/BrandNewPage.tsx',
      'src/app/routes/brand-new.tsx',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec eslint --max-warnings 0 src/views/brand-new-surface/ui/BrandNewPage.tsx src/app/routes/brand-new.tsx',
      'pnpm test:contracts',
      'pnpm typecheck',
      'pnpm exec playwright test tests/e2e/design-audits/a11y-ratchet.spec.ts tests/e2e/design-audits/contrast-ratchet.spec.ts',
      'pnpm decisions:check',
    ]);
  });

  it('suggests i18n message parity and typecheck for locale routing changes', () => {
    const result = suggestFocusedChecks([
      'src/i18n/routing.ts',
      'src/i18n/locales.ts',
      'messages/en.json',
      'messages/ko.json',
      'scripts/i18n/validate-messages.test.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/i18n/validate-messages.test.mjs',
      'pnpm exec eslint --max-warnings 0 src/i18n/routing.ts src/i18n/locales.ts',
      'pnpm typecheck',
      'pnpm test:desktop:check',
      'pnpm test:i18n:messages',
      'pnpm test:contracts',
    ]);
  });

  it('suggests lint and the planted cases of its own rules when ESLint config changes', () => {
    const result = suggestFocusedChecks(['eslint.config.mjs']);

    assert.deepEqual(domainCommands(result), [
      'pnpm lint',
      'pnpm exec vitest run tests/contract/architecture/closure-scope-lint.contract.test.ts tests/contract/architecture/platform-text-lint.contract.test.ts',
    ]);
  });

  it('suggests typecheck when TS config changes', () => {
    const result = suggestFocusedChecks(['tsconfig.json']);

    assert.deepEqual(domainCommands(result), ['pnpm typecheck']);
  });

  it('routes every E2E scope surface to the direct workflow contracts', () => {
    const command =
      'pnpm exec vitest run tests/contract/ci-gates/e2e-change-scope.contract.test.ts tests/contract/ci-gates/e2e-suite-split.contract.test.ts tests/contract/ci-gates/ci-bounded-network.contract.test.ts';
    const paths = [
      '.github/workflows/e2e.yml',
      '.github/actions/setup-playwright/action.yml',
      'tests/contract/ci-gates/e2e-change-scope.contract.test.ts',
      'tests/contract/ci-gates/e2e-suite-split.contract.test.ts',
      'tests/contract/ci-gates/ci-bounded-network.contract.test.ts',
    ];

    assert.ok(paths.length > 0, 'the E2E scope surface inventory must not be empty');
    for (const path of paths) {
      assert.ok(
        commandNames(suggestFocusedChecks([path])).includes(command),
        `${path} must recommend the E2E workflow contracts`,
      );
    }
  });

  it('suggests docs and package contracts for GitHub quality-gate files', () => {
    const result = suggestFocusedChecks([
      '.github/workflows/release-macos.yml',
      '.github/PULL_REQUEST_TEMPLATE.md',
    ]);

    assert.deepEqual(domainCommands(result), [
      'node --test scripts/ci/check-programs.test.mjs',
      // The release workflow is also where the MCP ecosystem bundle is built and
      // uploaded, so editing it re-checks that the registry entry still points at
      // an artifact the release actually carries.
      'pnpm test:mcp:bundle && pnpm mcp:registry:check',
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm test:mcp:docs',
      'pnpm acp:registry:check',
      // A workflow is where a node:test suite becomes reachable or stops being
      // reachable, so editing one re-checks that nothing now runs nowhere.
      'pnpm exec vitest run tests/contract/harness/agent-files.contract.test.ts tests/contract/agent-instructions/nested-agents-pointers.contract.test.ts tests/contract/agent-instructions/skill-routing.contract.test.ts tests/contract/agent-instructions/rules-path-scope.contract.test.ts tests/contract/security/secret-read-guard.contract.test.ts tests/contract/ci-gates/node-test-reachability.contract.test.ts tests/contract/agent-instructions/agent-file-citations.contract.test.ts',
      'pnpm test:mcp:package',
    ]);
    assert.deepEqual(result.escalations.map((row) => row.command), ['pnpm package:check']);
  });

  it('suggests docs contracts for GitHub community templates', () => {
    const result = suggestFocusedChecks([
      '.github/DISCUSSIONS-CATEGORIES.md',
      '.github/ISSUE_TEMPLATE/bug_report.yml',
      '.github/ISSUE_TEMPLATE/config.yml',
      '.github/ISSUE_TEMPLATE/feature_request.yml',
      '.github/ISSUE_TEMPLATE/onboarding_friction.yml',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm test:mcp:docs',
    ]);
    assert.deepEqual(result.escalations, []);
  });

  it('runs a changed test and every suite and contract that reaches a changed file through imports', () => {
    const result = suggestFocusedChecks([
      'src/shared/lib/cn.ts',
      'src/shared/lib/cn.test.ts',
      'src/widgets/docs-vault/ui/DocsVaultEditor.tsx',
    ]);
    const row = (prefix) => result.commands.find((item) => item.command.startsWith(prefix));
    assert.deepEqual(row('pnpm exec vitest run src/').paths, ['src/shared/lib/cn.test.ts']);
    assert.deepEqual(row('pnpm exec vitest related ').paths, ['src/shared/lib/cn.ts', 'src/widgets/docs-vault/ui/DocsVaultEditor.tsx']);
    assert.match(row('pnpm exec vitest related ').command, /--exclude='tests\/contract\/\*\*'/);
    // A `.tsx` change already runs the whole contract suite, so no contract is named.
    assert.ok(commandNames(result).includes('pnpm test:contracts'));
    assert.equal(result.commands.filter((item) => item.importGraph).length, 1);

    // Code outside src joins the Vitest rows when a suite or contract reaches it.
    const script = suggestFocusedChecks(['scripts/lib/desktop-release/release-secret-env.mjs']).commands.filter((item) => item.importGraph);
    assert.match(script[0].command, /^pnpm exec vitest related .* scripts\/lib\/desktop-release\/release-secret-env\.mjs$/);
    assert.ok(script[1].command.split(' ').includes('tests/contract/release/release-preflight.contract.test.ts'));
    assert.deepEqual(script[1].paths, ['scripts/lib/desktop-release/release-secret-env.mjs']);

    // Contracts start the launcher by its path, so they run beside its own node test.
    const mcp = suggestFocusedChecks(['mcp/src/index.js']).commands;
    assert.ok(mcp.some((item) => item.importGraph && item.command.includes('tests/contract/')));
    assert.ok(mcp.some((item) => item.command.includes('mcp/src/index.test.mjs')));

    // A deleted file is gone from Vitest's graph; the suites still importing it run by name.
    const deleted = suggestFocusedChecks([], { deletedPaths: ['scripts/lib/desktop-release/release-secret-env.mjs'] }).commands;
    const stale = 'src/views/download/lib/release/release-facts.test.ts';
    assert.ok(deleted.some((item) => item.importGraph && item.command.split(' ').includes(stale)));
  });

  it('suggests lint, related suites and typecheck for app/source TypeScript files without sibling tests', () => {
    const result = suggestFocusedChecks([
      'src/shared/config/site/site.ts',
      'src/shared/lib/theme.ts',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec eslint --max-warnings 0 src/shared/config/site/site.ts src/shared/lib/theme.ts',
      'pnpm typecheck',
    ]);
  });

  it('keeps the Git track E2E on the commit detail entry and its parts', () => {
    for (const path of [
      'src/widgets/atlas-git-panel/ui/CommitDetail.tsx',
      'src/widgets/atlas-git-panel/ui/commit-detail/DocumentHistory.tsx',
    ]) {
      const result = suggestFocusedChecks([path]);
      assert.ok(
        result.commands.some((row) => row.command.includes('git-track-geometry.spec.ts')),
        `missing Git track journey for ${path}`,
      );
    }
  });

  it('suggests the contextual meaning-editor E2E for the exact change-review owner', () => {
    const paths = ['src/features/ontology-change-review/ui/OntologyChangeReview.tsx'];
    const command = 'pnpm exec playwright test tests/e2e/contextual-meaning-editor.spec.ts';
    const result = suggestFocusedChecks(paths);
    const matches = result.commands.filter((row) => row.command === command);

    assert.equal(matches.length, 1);
    assert.deepEqual(matches[0].paths, paths);
  });

  it('suggests the touch-target E2E for the selected-node panel owner', () => {
    const paths = ['src/widgets/ontology-map/ui/OntologyMapDetailPanel.tsx'];
    const command = 'pnpm exec playwright test tests/e2e/gateway/touch-target-contract.spec.ts';
    const result = suggestFocusedChecks(paths);
    const matches = result.commands.filter((row) => row.command === command);

    assert.equal(matches.length, 1);
    assert.deepEqual(matches[0].paths, paths);
  });

  it('does not broaden installed-audit E2E mappings to neighboring tests or helpers', () => {
    const protectedCommands = new Set([
      'pnpm exec playwright test tests/e2e/contextual-meaning-editor.spec.ts',
      'pnpm exec playwright test tests/e2e/gateway/touch-target-contract.spec.ts',
    ]);
    const result = suggestFocusedChecks([
      'src/widgets/ontology-map/interaction/free-area.test.ts',
      'src/views/home/model/inspector/use-node-datasheet-model.ts',
      'src/features/ontology-change-review/ui/OntologyChangeReview.test.tsx',
      'src/widgets/ontology-map/ui/OntologyMapDetailPanel.test.tsx',
    ]);

    assert.deepEqual(
      commandNames(result).filter((command) => protectedCommands.has(command)),
      [],
    );
  });

  it('suggests direct Playwright specs for changed e2e tests', () => {
    const result = suggestFocusedChecks([
      'tests/e2e/gateway/public-surface-health.spec.ts',
      'tests/e2e/vault-session/vault-launch-chooser.spec.ts',
    ]);

    /*
     * `tsc` is appended: e2e specs are TypeScript and `tsconfig.json` includes every .ts file, so CI's
     * `tsc --noEmit` checks them. The direct spec still comes first.
     */
    assert.deepEqual(domainCommands(result), [
      'pnpm exec playwright test tests/e2e/gateway/public-surface-health.spec.ts',
      'pnpm exec playwright test tests/e2e/vault-session/vault-launch-chooser.spec.ts',
      // A spec may not add a fixed sleep.
      'pnpm test:e2e:sleeps && pnpm e2e:sleeps:check',
      'pnpm typecheck',
    ]);
  });

  it('suggests focused smoke checks for test runner config changes', () => {
    const vitest = suggestFocusedChecks(['vitest.config.ts', 'vitest.setup.ts']);

    assert.deepEqual(domainCommands(vitest), [
      'pnpm exec vitest run src/shared/lib/cn.test.ts tests/contract/vault-format/vault-schema.contract.test.ts',
    ]);

    const playwright = suggestFocusedChecks(['playwright.config.ts']);

    assert.deepEqual(domainCommands(playwright), [
      'pnpm exec playwright test tests/e2e/vault-session/vault-launch-chooser.spec.ts',
    ]);
  });

  it('suggests the token gates and overflow smoke for global styling changes', () => {
    const result = suggestFocusedChecks(['app/globals.css', 'app/styles/tokens.css']);

    assert.deepEqual(domainCommands(result), [
      // The title bar's Rust test reads `--app-title-bar-height` from tokens.css.
      'pnpm mcp:build-binary && pnpm rust:test -p ontology-atlas',
      'pnpm check:tokens',
      TOKEN_GATES_COMMAND,
      'pnpm exec playwright test tests/e2e/design-audits/overflow-sweep.spec.ts',
      'pnpm exec playwright test tests/e2e/site/website-page-fit.spec.ts',
      'pnpm exec playwright test tests/e2e/design-audits/responsive-overflow-audit.spec.ts',
      'pnpm exec playwright test tests/e2e/design-audits/hover-contrast.spec.ts',
      'pnpm exec playwright test tests/e2e/design-audits/focus-ring-contrast.spec.ts',
    ]);
  });

  it('suggests focused benchmark checks', () => {
    const result = suggestFocusedChecks([
      'scripts/benchmark/benchmark.mjs',
      'scripts/benchmark/benchmark-change-flow.mjs',
      'scripts/benchmark/benchmark-scale.mjs',
      'scripts/perf/perf-vault.mjs',
      'scripts/perf/perf-graph.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/benchmark/benchmark-change-flow.test.mjs',
      'pnpm benchmark --dry-run',
      'pnpm benchmark:change-flow --dry-run',
      'pnpm benchmark:scale --dry-run',
      'node scripts/perf/perf-vault.mjs 10',
      'node --test scripts/perf/perf-graph.test.mjs',
      'pnpm perf:graph:check',
      'pnpm perf:graph:scale',
    ]);
  });

  it('suggests script-reference checks for docs whose pnpm references are scanned', () => {
    const result = suggestFocusedChecks([
      'README.md',
      'docs/DEVELOPMENT-CHECKS.md',
      'docs/benchmark/README.md',
      'mcp/README.md',
      'scripts/migrations/README.md',
      '.claude/rules/testing.md',
      '.claude/skills/ontology-bootstrap/SKILL.md',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm docs-vault:build',
      'pnpm exec vitest run tests/contract/vault-data/bundled-vault-budget.contract.test.ts',
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm docs:meta && pnpm docs:move -- --check',
      'pnpm docs:surface:check',
      'pnpm vault:migrate --list',
      'pnpm test:dogfood:script-refs',
      'pnpm dev-checks:check',
      // `.claude/rules/testing.md` and the skill are agent files, and a rule's
      // globs are what the nested `AGENTS.md` pointers derive from.
      'pnpm agents:check',
      'pnpm exec vitest run tests/contract/harness/agent-files.contract.test.ts tests/contract/agent-instructions/nested-agents-pointers.contract.test.ts tests/contract/agent-instructions/skill-routing.contract.test.ts tests/contract/agent-instructions/rules-path-scope.contract.test.ts tests/contract/security/secret-read-guard.contract.test.ts tests/contract/ci-gates/node-test-reachability.contract.test.ts tests/contract/agent-instructions/agent-file-citations.contract.test.ts',
      'pnpm test:mcp:docs',
      'pnpm vault:validate',
    ]);
  });

  it('suggests package contracts for lockfile changes', () => {
    const rootLock = suggestFocusedChecks(['pnpm-lock.yaml']);

    assert.deepEqual(domainCommands(rootLock), ['pnpm test:mcp:package', 'pnpm licenses:check', 'pnpm notice:check']);
    assert.deepEqual(rootLock.escalations.map((row) => row.command), ['pnpm package:check']);

    const mcpPackage = suggestFocusedChecks(['mcp/package.json']);

    assert.ok(domainCommands(mcpPackage).includes('pnpm test:mcp:package'));
    assert.deepEqual(mcpPackage.escalations.map((row) => row.command), ['pnpm package:check', 'pnpm dogfood:walk']);
  });

  it('suggests the advisor self-test when the focused-check advisor changes', () => {
    const result = suggestFocusedChecks([
      'scripts/lib/ci/focused-check-suggestions.mjs',
      'scripts/ci/suggest-focused-checks.test.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/lib/ci/focused-check-suggestions.test.mjs',
      'pnpm exec node --test scripts/ci/suggest-focused-checks.test.mjs',
      'pnpm test:ci:impact',
      'node --test scripts/ci/check-programs.test.mjs',
      'pnpm test:checks:changed',
    ]);
  });

  it('suggests the landing tests when a module the lander is built from changes', () => {
    for (const path of ['scripts/lib/landing/pr-land/landing-lock.mjs', 'scripts/lib/landing/pr-land/landing-lock.test.mjs', 'scripts/lib/landing/pr-land/fake-github.mjs']) {
      assert.ok(commandNames(suggestFocusedChecks([path])).includes('pnpm test:pr:land'), `${path} must recommend the landing tests`);
    }
  });

  it('suggests the desktop checker tests when the release-status entry or a module changes', () => {
    for (const path of [
      'scripts/desktop-release/check-macos-release-status.mjs',
      'scripts/desktop-release/check-macos-release-status.test.mjs',
      'scripts/desktop-release/release-status/status-report.mjs',
      'scripts/desktop-release/release-status/status-report.test.mjs',
    ]) {
      assert.ok(commandNames(suggestFocusedChecks([path])).includes('pnpm test:desktop:check'), `${path} must recommend the desktop checker tests`);
    }
  });

  it('routes every CI impact surface to its planner and executor contract', () => {
    const paths = [
      'scripts/ci/classify-change.mjs',
      'scripts/ci/classify-change.test.mjs',
      'scripts/ci/plan-base.mjs',
      'scripts/ci/plan-base.test.mjs',
      'scripts/ci/run-ci-lane.mjs',
      'scripts/ci/run-ci-lane.test.mjs',
      'scripts/lib/ci/focused-check-suggestions.mjs',
      'scripts/lib/ci/focused-check-suggestions.test.mjs',
      'scripts/ci/suggest-focused-checks.mjs',
      'scripts/ci/suggest-focused-checks.test.mjs',
      '.github/workflows/checks.yml',
      '.github/workflows/e2e.yml',
      '.github/actions/setup-playwright/action.yml',
    ];

    assert.ok(paths.length > 0, 'CI impact surface inventory must not be empty');
    for (const path of paths) {
      assert.ok(
        commandNames(suggestFocusedChecks([path])).includes('pnpm test:ci:impact'),
        `${path} must recommend the CI impact contract`,
      );
    }
  });

  it('suggests docs contracts when the shared package contract test changes', () => {
    const result = suggestFocusedChecks([
      'scripts/packaging/check-package-contracts.mjs',
      'scripts/packaging/check-package-contracts.test.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec node --test scripts/packaging/check-package-contracts.test.mjs',
      'pnpm test:mcp:package',
      'pnpm test:mcp:docs',
    ]);
    assert.deepEqual(result.commands[0].paths, [
      'scripts/packaging/check-package-contracts.mjs',
      'scripts/packaging/check-package-contracts.test.mjs',
    ]);
  });

  it('formats no-change and mapped suggestions for terminal use', () => {
    assert.match(formatFocusedCheckSuggestions(suggestFocusedChecks([])), /no changed paths/);

    const output = formatFocusedCheckSuggestions(suggestFocusedChecks(['scripts/dogfood/dogfood-status.mjs']));
    assert.match(output, /\[focused-checks\] 1 changed path/);
    assert.match(output, /pnpm test:dogfood:status/);
    assert.match(output, /pnpm test:mcp:maintenance/);
    assert.match(output, /pnpm vault:validate/);
  });

  it('recommends the capability-claim gate too when the copy catalog changes', () => {
    // Editing the message catalogue must also suggest the desktop gate that pins capability claims,
    // not only catalogue consistency.
    const commands = commandNames(suggestFocusedChecks(['messages/ko.json']));
    assert.ok(commands.includes('pnpm test:i18n:messages'), 'the catalog consistency check is not recommended');
    assert.ok(
      commands.includes('pnpm test:desktop:check'),
      'copy changed but the capability-claim gate is not recommended',
    );
    // Idling guard — a rule that attaches to any path is noise, not a rule.
    assert.ok(
      !suggestFocusedChecks(['src/views/home/ui/HomePage.tsx']).commands.some(
        (s) => s.command === 'pnpm test:desktop:check',
      ),
      'the desktop gate is recommended for screens unrelated to copy; the rule is too broad',
    );
  });

  /**
   * `tsconfig` decides the reach of type checking, not the advisor: vitest does not check types, and
   * `tsconfig.json` includes every .ts file, so test files need `tsc` too.
   */
  it('recommends the type check for everything tsconfig covers, test files included', () => {
    const typecheck = (path) =>
      suggestFocusedChecks([path]).commands.some(
        (s) => s.command === 'pnpm typecheck',
      );

    assert.ok(typecheck('tests/contract/release/release-preflight.contract.test.ts'), 'tests/**');
    assert.ok(typecheck('src/shared/lib/cn.test.ts'), 'a test file in src');

    // What already worked still works — confirming the reach was widened without narrowing.
    assert.ok(typecheck('src/shared/lib/cn.ts'), 'product code in src');
    assert.ok(typecheck('src/app/routes/index.tsx'), 'a route module');
    assert.ok(typecheck('tsconfig.json'), 'tsconfig itself');
  });

  it('does not recommend the type check for untyped files, so it is not merely widened', () => {
    const typecheck = (path) =>
      suggestFocusedChecks([path]).commands.some(
        (s) => s.command === 'pnpm typecheck',
      );
    assert.ok(!typecheck('docs/DECISIONS.md'));
    assert.ok(!typecheck('scripts/docs-vault/build-docs-vault.mjs'));
  });

  /**
   * Do not use a readout as a gate: `dogfood:status` exits 1 on an immature graph, which would block
   * every vault-editing push for an unrelated reason.
   */
  it('also recommends the copy gate for Markdown rendered on screen', () => {
    // The integrity check and the copy check measure different things: an em dash in vault prose
    // passes `vault:validate`.
    const prose = 'pnpm test:run tests/contract/copy/em-dash-ratchet.contract.test.ts';
    for (const path of [
      'docs/ontology/elements/agents-destination.md',
      'docs/guide/getting-started.md',
      'samples/storefront/domains/catalog.md',
      'docs/CHANGELOG.md',
    ]) {
      const commands = domainCommands(suggestFocusedChecks([path]));
      assert.ok(commands.includes(prose), `the copy gate is not recommended for ${path}`);
    }
    // Does not drag in the vault's non-markdown files.
    const other = commandNames(suggestFocusedChecks(['src/views/agents/ui/AgentsPage.tsx']));
    assert.ok(!other.includes(prose), 'the copy gate is recommended for an unrelated code change');
  });

  it('recommends the check that reports only what is broken for vault changes', () => {
    const commands = commandNames(suggestFocusedChecks(['docs/ontology/README.md']));
    assert.ok(commands.includes('pnpm vault:validate'), 'the integrity check is not recommended');
    assert.ok(
      // `test:dogfood:status` (that script's unit tests) is a legitimate gate — it
      // measures whether the script runs correctly, not whether the graph is mature.
      !commands.includes('pnpm dogfood:status'),
      'readiness reading material is recommended as a gate; it still exits 1 even when less mature',
    );
  });
});

describe('agent-file surface', () => {
  it('recommends the agent-file gate for every tree it inventories', () => {
    for (const path of [
      'CLAUDE.md',
      'AGENTS.md',
      'src/AGENTS.md',
      '.claude/agents/code-reviewer.md',
      '.claude/skills/ui-build/SKILL.md',
      '.claude/settings.json',
      '.agents/skills/ui-build/SKILL.md',
      '.agents/agents/code-reviewer.md',
      '.codex/hooks.json',
      '.mcp.json',
    ]) {
      assert.ok(
        domainCommands(suggestFocusedChecks([path])).includes('pnpm agents:check'),
        `${path} must recommend pnpm agents:check`,
      );
    }
  });

  it('leaves the starter-vault templates out — they are product data', () => {
    for (const path of ['templates/starter-vault/en/AGENTS.md', 'templates/starter-vault/ko/AGENTS.md']) {
      assert.ok(
        !domainCommands(suggestFocusedChecks([path])).includes('pnpm agents:check'),
        `${path} is a shipped starter vault, not this repository's agent surface`,
      );
    }
  });

  it('recommends the hook tests for every hook script, not a chosen two', () => {
    for (const path of [
      '.claude/hooks/block-unsafe-git.sh',
      '.claude/hooks/block-generated-edit.sh',
      '.claude/hooks/block-npm-publish.sh',
      '.claude/hooks/inject-ontology-summary.sh',
      '.claude/hooks/fast-sensor.sh',
      '.codex/hooks/block-unsafe-git.sh',
      '.githooks/commit-msg',
      '.githooks/commit-msg-language.mjs',
      '.codex/hooks/block-secret-read.sh',
      '.gitignore',
    ]) {
      assert.ok(
        domainCommands(suggestFocusedChecks([path])).includes('pnpm test:claude:hooks'),
        `${path} must recommend pnpm test:claude:hooks`,
      );
    }
  });

  it('recommends the agent-files and nested-pointer contracts for either input', () => {
    const contract =
      'pnpm exec vitest run tests/contract/harness/agent-files.contract.test.ts tests/contract/agent-instructions/nested-agents-pointers.contract.test.ts tests/contract/agent-instructions/skill-routing.contract.test.ts tests/contract/agent-instructions/rules-path-scope.contract.test.ts tests/contract/security/secret-read-guard.contract.test.ts tests/contract/ci-gates/node-test-reachability.contract.test.ts tests/contract/agent-instructions/agent-file-citations.contract.test.ts';
    for (const path of [
      'src/entities/agent-files/model/agent-files.ts',
      'tests/fixtures/agent-files-cases.mjs',
      '.claude/rules/testing.md',
      'src/AGENTS.md',
      'AGENTS.md',
      'CLAUDE.md',
      '.claude/rules/forbidden.md',
      '.claude/settings.json',
      '.gitignore',
      '.claude/skills/ui-build/SKILL.md',
      '.agents/skills/ui-build/SKILL.md',
    ]) {
      assert.ok(
        domainCommands(suggestFocusedChecks([path])).includes(contract),
        `${path} must recommend the agent-files and nested-pointer contracts`,
      );
    }
  });
});

describe('deleted paths participate in rule matching without reaching file-reading commands', () => {
  // Deletions must still take part in rule matching: a deletion-only change must not print "nothing
  // to run" (a deleted route still needs decisions:check, a deleted vault doc docs-vault:check).
  it('a deleted vault doc still suggests the docs-vault and ledger checks', () => {
    const suggestions = suggestFocusedChecks([], {
      deletedPaths: ['docs/ontology/capabilities/gone.md'],
    });
    const commands = suggestions.commands.map((c) => c.command);
    assert.ok(commands.includes('pnpm docs-vault:build'), commands.join('\n'));
    assert.deepEqual(suggestions.deletedPaths, ['docs/ontology/capabilities/gone.md']);
  });

  it('a deleted route file still suggests decisions:check', () => {
    const suggestions = suggestFocusedChecks([], {
      deletedPaths: ['src/app/routes/$locale/_app/foo.tsx'],
    });
    const commands = suggestions.commands.map((c) => c.command);
    assert.ok(commands.includes('pnpm decisions:check'), commands.join('\n'));
  });

  it('a deleted source file suggests the vault path audit, and an edited one does not', () => {
    const deleted = suggestFocusedChecks([], { deletedPaths: ['src/features/gone/lib/gone.ts'] });
    assert.ok(commandNames(deleted).includes('pnpm vault:audit'), commandNames(deleted).join('\n'));
    const edited = suggestFocusedChecks(['src/features/library/lib/wiki/tauri-wiki-judgement.ts']);
    assert.ok(!commandNames(edited).includes('pnpm vault:audit'), commandNames(edited).join('\n'));
  });

  it('no per-file command embeds a deleted path', () => {
    const suggestions = suggestFocusedChecks([], {
      deletedPaths: ['src/views/gone/ui/GonePage.tsx'],
    });
    for (const c of suggestions.commands) {
      assert.ok(!c.command.includes('GonePage'), c.command);
    }
  });
});

describe('rule files under scripts/lib/check-rules are the registry', () => {
  // A new check is a new file in the registry directory; this proves the file alone is enough.
  it('picks up a new rule file without editing any other file', async () => {
    const scratch = mkdtempSync(join(tmpdir(), 'check-rules-'));
    try {
      const directory = join(scratch, 'check-rules');
      cpSync(CHECK_RULES_DIRECTORY, directory, { recursive: true });
      const before = await importCheckRules(pathToFileURL(`${directory}/`));
      writeFileSync(
        join(directory, 'zz-new-area.mjs'),
        [
          'export const rules = [',
          "  { command: 'pnpm test:new-area', reason: 'new area changed', matches: [/^new-area\\//] },",
          '];',
          'export const directTests = {',
          "  script: [['scripts/new-area.mjs', 'scripts/new-area.test.mjs']],",
          '};',
          '',
        ].join('\n'),
      );
      const after = await importCheckRules(pathToFileURL(`${directory}/`));

      assert.deepEqual(after.rules.slice(0, -1), before.rules);
      assert.equal(after.rules.at(-1).command, 'pnpm test:new-area');
      assert.ok(after.rules.at(-1).matches[0].test('new-area/x.mjs'));
      assert.equal(after.directTests.script.bySource.get('scripts/new-area.mjs'), 'scripts/new-area.test.mjs');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('sorts by order, then file name, then position, with unordered rules last', () => {
    const rule = (command, order) => ({ command, reason: command, matches: [/x/], ...(order === undefined ? {} : { order }) });
    const { rules } = composeCheckRules([
      { name: 'b.mjs', module: { rules: [rule('b-unordered'), rule('b-20', 20)] } },
      { name: 'a.mjs', module: { rules: [rule('a-20', 20), rule('a-unordered'), rule('a-10', 10)] } },
    ]);
    assert.deepEqual(
      rules.map((row) => row.command),
      ['a-10', 'a-20', 'b-20', 'a-unordered', 'b-unordered'],
    );
  });

  it('refuses a malformed rule or two files mapping one source to different tests', () => {
    assert.throws(
      () => composeCheckRules([{ name: 'bad.mjs', module: { rules: [{ command: 'x', reason: 'y', matches: ['not-a-regexp'] }] } }]),
      /check-rules\/bad\.mjs: rules\[0\]/,
    );
    assert.throws(
      () =>
        composeCheckRules([
          { name: 'a.mjs', module: { directTests: { script: [['s.mjs', 'a.test.mjs']] } } },
          { name: 'b.mjs', module: { directTests: { script: [['s.mjs', 'b.test.mjs']] } } },
        ]),
      /check-rules\/b\.mjs: s\.mjs already maps to a\.test\.mjs/,
    );
  });

  it('treats a rule file as advisor and CI-planner surface', () => {
    const commands = commandNames(suggestFocusedChecks(['scripts/lib/check-rules/mcp.mjs']));
    assert.ok(commands.includes('pnpm test:checks:changed'), commands.join('\n'));
    assert.ok(commands.includes('pnpm test:ci:impact'), commands.join('\n'));
  });
});

describe('security surfaces', () => {
  const securityRow = (path) =>
    suggestFocusedChecks([path]).commands.find((row) => row.command === SECURITY_COMMAND);

  it('asks for the security lens where untrusted input meets a capability', () => {
    for (const path of [
      'mcp/src/index.js',
      'src-tauri/crates/mcp-server/src/runtime.rs',
      'src-tauri/src/lib.rs',
      '.github/workflows/checks.yml',
      'pnpm-lock.yaml',
      'src/shared/lib/desktop-shell/tauri-external-link.ts',
      'src/features/acp-session/model/acp-client.ts',
      'src/features/acp-session/model/permissions/permission-answer.ts',
    ]) {
      assert.match(securityRow(path)?.reason ?? '', /`security` lens/, path);
    }
  });

  it('runs the security contracts without the lens where vault or agent text is rendered', () => {
    for (const path of ['src/widgets/docs-vault/ui/DocsVaultViewer.tsx', 'src/widgets/acp-chat-panel/ui/AcpChatPanel.tsx']) {
      const row = securityRow(path);
      assert.ok(row, path);
      assert.doesNotMatch(row.reason, /`security` lens/, path);
    }
  });

  it('keeps the Library screens and the model files behind them on the security contracts', () => {
    for (const path of [
      'src/views/library/ui/wiki/WikiCitationPopover.tsx',
      'src/views/library/ui/check-report/SemanticLedger.tsx',
      'src/views/library/ui/questions/desk/DeskReport.tsx',
      'src/views/library/model/turns/use-library-turns.ts',
      'src/views/library/model/reader/reader-landing.ts',
    ]) {
      assert.ok(securityRow(path), path);
    }
  });

  it('stays silent outside every security surface', () => {
    for (const path of ['src/shared/lib/cn.ts', 'mcp/src/index.test.mjs', 'docs/README.md', 'templates/starter-vault/en/README.md']) {
      assert.equal(securityRow(path), undefined, path);
    }
  });
});

describe('message catalogue related-tests rule', () => {
  it('names the composite of every locale it is given', () => {
    assert.equal(
      relatedMessagesCommand(['en', 'ja', 'ko', 'zh']),
      "pnpm exec vitest related --run --passWithNoTests --exclude='tests/contract/**' messages/en.json messages/ja.json messages/ko.json messages/zh.json",
    );
    assert.equal(relatedMessagesCommand(), relatedMessagesCommand(['en', 'ja', 'ko', 'zh']));
  });
});

describe('node tests for a changed script', () => {
  const commandsFor = (paths) => suggestFocusedChecks(paths).commands.map((item) => item.command);

  it('suggests the tests that import the script by its resolved path, not by its file name', () => {
    const markdown = commandsFor(['scripts/quality/markdown-language/inventory.mjs']);
    assert.ok(markdown.includes('pnpm exec node --test scripts/quality/markdown-language/inventory.test.mjs'));
    assert.ok(!markdown.includes('pnpm exec node --test scripts/quality/source-language/inventory.test.mjs'));
    assert.ok(commandsFor(['scripts/lib/design/ui-audit-checks.mjs']).includes('pnpm exec node --test scripts/design/ui-audit.test.mjs'));
  });

  it('lists a command once even when two rules reach it', () => {
    const commands = commandsFor(['scripts/lib/ci/focused-check-suggestions.mjs', 'scripts/ci/suggest-focused-checks.mjs']);
    assert.equal(commands.length, new Set(commands).size);
  });
});

describe('files changed only in comments', () => {
  it('keep their lint and language checks but run none of their tests', () => {
    const paths = ['tests/e2e/map/camera/camera-transition.spec.ts', 'src/widgets/ontology-map/interaction/free-area.ts', 'scripts/harness/review-facts.mjs'];
    const all = suggestFocusedChecks(paths).commands.map((item) => item.command);
    const skipped = suggestFocusedChecks(paths, { commentOnlyPaths: paths }).commands.map((item) => item.command);
    const tests = (commands) => commands.filter((command) => /playwright test|vitest related|node --test/.test(command));
    assert.ok(tests(all).length >= 3);
    assert.deepEqual(tests(skipped), []);
    assert.ok(skipped.includes(TEST_HYGIENE_COMMAND), 'the test-title ratchet still runs');
    const config = suggestFocusedChecks(['eslint.config.mjs'], { commentOnlyPaths: ['eslint.config.mjs'] }).commands.map((item) => item.command);
    assert.ok(!config.includes('pnpm lint'), 'a comment in the lint config does not rerun the whole lint');
    assert.ok(skipped.includes(SOURCE_LANGUAGE_COMMAND));
    assert.ok(skipped.some((command) => command.startsWith('pnpm exec eslint')));
  });
});


describe('rendered UI audit coverage', () => {
  it('routes each audit implementation file to numerical and real-browser probes', () => {
    const paths = [
      'scripts/design/ui-audit.mjs',
      'scripts/design/ui-audit.test.mjs',
      'scripts/lib/design/ui-audit-probe.mjs',
      'scripts/lib/design/ui-audit-checks.mjs',
    ];
    assert.equal(paths.filter(existsSync).length, 4);
    for (const path of paths) {
      const commands = commandNames(suggestFocusedChecks([path]));
      assert.ok(commands.includes('pnpm test:ui:audit'), path);
      assert.ok(commands.includes('pnpm exec playwright test tests/e2e/design-audits/ui-audit-probe.spec.ts'), path);
    }
  });
});

describe('files moved into a subfolder keep their rules', () => {
  it('checks the committed MCP catalogue and runs the security contracts for the site content security policy', () => {
    const subjects = [
      ['src/shared/config/mcp/mcp-catalogue.generated.ts', 'pnpm mcp:catalogue:check'],
      ['src/shared/config/site/web-content-security-policy.ts', SECURITY_COMMAND],
    ];
    for (const [path, command] of subjects) {
      assert.ok(existsSync(path), path);
      assert.ok(commandNames(suggestFocusedChecks([path])).includes(command), `${path} -> ${command}`);
    }
  });

  it('runs the security contracts for a native bridge in a nested folder such as the vector search commands', () => {
    const path = 'src/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors.ts';
    assert.ok(existsSync(path), path);
    assert.ok(commandNames(suggestFocusedChecks([path])).includes(SECURITY_COMMAND));
  });

  it('runs the security contracts for the folder watch bridge and the folder-name proof for the vault provider', () => {
    const subjects = [
      ['src/entities/vault-session/model/vault-provider/TauriVaultWatchBridge.tsx', SECURITY_COMMAND],
      [
        'src/entities/vault-session/model/vault-provider/LocalVaultProvider.tsx',
        'pnpm exec playwright test tests/e2e/map/map-open-folder-stays-named.spec.ts',
      ],
    ];
    for (const [path, command] of subjects) {
      assert.ok(existsSync(path), path);
      assert.ok(commandNames(suggestFocusedChecks([path])).includes(command), `${path} -> ${command}`);
    }
  });
});
