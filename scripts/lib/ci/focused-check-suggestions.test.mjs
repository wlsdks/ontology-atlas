import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

import { PROMPT_SOURCE_FILES } from '../benchmark/construction-prompts.mjs';
import { RUST_LINT_COMMAND, RUST_PLAN_RULES_COMMAND, WINDOWS_RUST_LINT_COMMAND, isRustCrateTestCommand, rustCrateTestRow } from '../check-rules/desktop.mjs';
import { DESKTOP_COPY_COMMAND, DESKTOP_COPY_TESTS } from '../check-rules/i18n.mjs';
import { rules as SECURITY_RULES } from '../check-rules/security.mjs';
import { suiteImportingAScript } from '../import-graph/suite-importing-a-script.mjs';

import {
  CHECK_RULES_DIRECTORY,
  composeCheckRules,
  formatFocusedCheckSuggestions,
  importCheckRules,
  normalizeChangedPath,
  suggestFocusedChecks,
} from './focused-check-suggestions.mjs';
import { packageScriptFiles } from './package-script-files.mjs';

const SOURCE_LANGUAGE_COMMAND = 'pnpm source:language';
const DEAD_CODE_COMMAND = 'pnpm knip';
const COMMENT_REFS_COMMAND = 'pnpm docs:comment-refs';
function commandNames(result) {
  return result.commands.map((row) => row.command);
}

// The source-language gate is intentionally cross-cutting. Domain-specific tests
// keep asserting their own exact ordering, while one dedicated test below owns
// the invariant that every supported source path adds this shared gate exactly once.
// Per-file lint of changed scripts, tests and packages applies to every such path, like the
// source-language scan, so domain assertions leave it out; its own test pins it.
const isScriptLint = (command) => command.startsWith('pnpm exec eslint --max-warnings 0 --no-warn-ignored ');

/** Every change runs every contract, so domain assertions leave the row out; its own test pins it. */
const CONTRACTS_COMMAND = 'pnpm test:contracts';
/** The security rows share that command and differ by their reason. */
const securityRow = (path) =>
  suggestFocusedChecks([path]).commands.find((row) => SECURITY_RULES.some((rule) => rule.reason === row.reason));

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
      command !== CONTRACTS_COMMAND &&
      !isScriptLint(command) &&
      !isScriptTest(command),
  );
}

/** A script test a changed script reaches; `node tests for a changed script` judges those. */
function isScriptTest(command) {
  return /^pnpm exec node --test scripts\//.test(command);
}

describe('focused check suggestions', () => {
  it('runs every contract test once for any path, changed, deleted or edited in comments only', () => {
    const planned = (...args) => commandNames(suggestFocusedChecks(...args)).filter((command) => command === CONTRACTS_COMMAND).length;
    for (const path of ['messages/ja/changeBriefing.json', 'docs/FEATURES.md', 'src/shared/lib/cn.ts', 'src-tauri/src/lib.rs', '.gitignore', 'a-kind-of-file-nobody-listed.xyz']) {
      assert.equal(planned([path]), 1, path);
      assert.equal(planned([], { deletedPaths: [path] }), 1, `deleted ${path}`);
      assert.equal(planned([path], { commentOnlyPaths: [path] }), 1, `comments of ${path}`);
    }
    assert.equal(planned([]), 0);
  });

  it('names no contract file in any rule, so no list can leave one out', async () => {
    const { rules, escalations } = await importCheckRules();
    assert.ok(rules.length > 50);
    const naming = [...rules, ...escalations].map((rule) => rule.command).filter((command) => command.replaceAll("--exclude='tests/contract/**'", '').includes('tests/contract/'));
    assert.deepEqual(naming, []);
  });

  it('routes shared skill procedures and recording guidance to their existing checks', () => {
    const subjects = [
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
      'pnpm rust:test -p mcp-server -p ontology-atlas -p open-folder -p vault-document',
      'pnpm docs-vault:build',
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm test:mcp:docs',
      'pnpm vault:validate',
    ]);
  });

  it('suggests docs-vault freshness for any markdown doc indexed by the static docs vault', () => {
    const result = suggestFocusedChecks(['docs/FEATURES.md']);

    assert.deepEqual(domainCommands(result), [
      'pnpm docs-vault:build',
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
    assert.deepEqual(ruleCommands(gate).filter((command) => command !== DEAD_CODE_COMMAND && command !== COMMENT_REFS_COMMAND && command !== CONTRACTS_COMMAND && !isScriptLint(command) && !isScriptTest(command)), [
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

  it('suggests narrow vault tooling tests for vault helper scripts', () => {
    const result = suggestFocusedChecks([
      'scripts/docs-vault/build-docs-vault.mjs',
      'scripts/vault/validate-vault.mjs',
      'scripts/vault/audit-vault-paths.test.mjs',
      'scripts/vault/migrate-vault.mjs',
      'scripts/migrations/2026-05-04-trim-frontmatter-values.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm test:docs-vault',
      'pnpm test:vault:validate',
      'pnpm test:vault:audit',
      // The generator decides the shape of the bundled vault data, so the desktop static budget
      // measurement is suggested with it.
      'pnpm build:unless-built && pnpm desktop:perf',
      'pnpm test:vault:migrate',
      'pnpm vault:migrate --list',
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
      'pnpm test:i18n:messages',
    ]);
  });

  it('suggests the executable frontmatter-example gate for public guide changes', () => {
    const result = suggestFocusedChecks(['docs/guide/relations.md']);

    assert.deepEqual(domainCommands(result), [
      'pnpm docs-vault:build',
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm docs:meta && pnpm docs:move -- --check',
      'pnpm test:guide-examples',
    ]);
  });

  it('runs the prose and link checks when only a translated guide chapter changes', () => {
    const result = suggestFocusedChecks(['docs-i18n/guide/ko/relations.md']);

    assert.deepEqual(domainCommands(result), [
      'pnpm docs:language',
      'pnpm docs:links',
    ]);
  });

  it('suggests the offline guide-example gate for the external judgment probe', () => {
    for (const path of ['examples/external-judgment/probe.mjs', 'examples/external-judgment/probe.test.mjs']) {
      assert.ok(commandNames(suggestFocusedChecks([path])).includes('pnpm test:guide-examples'), path);
    }
  });

  it('suggests lint and the type check for parser and validator-table drift', () => {
    const result = suggestFocusedChecks([
      'src/shared/lib/vault-document/heading-anchor.ts',
      'tests/fixtures/validate-vault-cases.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm rust:test -p agent-harness',
      'pnpm exec eslint --max-warnings 0 src/shared/lib/vault-document/heading-anchor.ts',
      'pnpm typecheck',
    ]);
  });

  it('routes a Harness screen change through its rendered views', () => {
    const result = suggestFocusedChecks(['src/views/architecture/ui/HarnessPage.tsx']);

    assert.deepEqual(domainCommands(result), [
      'pnpm exec eslint --max-warnings 0 src/views/architecture/ui/HarnessPage.tsx',
      'pnpm exec playwright test tests/e2e/harness/harness-tab.spec.ts',
      'pnpm typecheck',
    ]);
  });

  it('suggests narrow dogfood helper tests before broader dogfood gates', () => {
    const result = suggestFocusedChecks([
      'scripts/lib/dogfood-walk/dogfood-args.mjs',
      'scripts/dogfood/dogfood-status.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm test:dogfood:args',
      'pnpm test:dogfood:status',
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
      'scripts/lib/ci/test-name-pattern.mjs',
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
      'pnpm test:claude:hooks',
      'pnpm agents:check',
    ]);
  });

  it('routes the GitHub Pages deploy workflow to the desktop readiness contract', () => {
    const result = suggestFocusedChecks(['.github/workflows/deploy-pages.yml']);

    const commands = domainCommands(result);
    assert.ok(commands.includes('pnpm test:desktop:check'));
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
    const result = suggestFocusedChecks(['src-tauri/src/app_shell/webview_verify/dom_marker_probe.js']);

    assert.ok(
      result.commands.some((row) => row.command === 'pnpm test:desktop:check'),
      'a DOM probe edit must run the payload contract that reads the probe',
    );
  });

  it('asks the outside ACP registry only for a change that refreshes it', () => {
    const subjects = [
      'scripts/registry-snapshots/build-acp-registry.mjs',
      'scripts/registry-snapshots/build-acp-registry.test.mjs',
      'src-tauri/crates/agent-hosting/src/acp-registry.json',
    ];
    for (const subject of subjects) {
      assert.ok(
        commandNames(suggestFocusedChecks([subject])).includes('pnpm acp:registry:check'),
        `${subject} must recommend the ACP registry check`,
      );
    }
    for (const other of ['src-tauri/crates/agent-hosting/src/acp.rs', 'src-tauri/crates/agent-hosting/src/acp/isolation.rs', '.github/workflows/release-macos.yml', 'src/views/home/ui/HomePage.tsx']) {
      assert.ok(
        !commandNames(suggestFocusedChecks([other])).includes('pnpm acp:registry:check'),
        `${other} must not fail because someone else published a version`,
      );
    }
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
      'pnpm exec eslint --max-warnings 0 src/shared/lib/vault-folder/native-vault/tauri-vault-handle.ts src/shared/lib/vault-folder/native-vault/tauri-vault-handle.test.ts ' +
        'src/views/root-entry/ui/RootEntryPage.tsx src/views/root-entry/ui/RootEntryPage.test.tsx ' +
        'src/views/docs-vault/lib/persistence.ts src/views/docs-vault/ui/DocsVaultPage.tsx ' +
        'src/widgets/app-settings-menu/ui/AppSettingsMenu.tsx',
      'pnpm exec vitest run src/shared/lib/vault-folder/native-vault/tauri-vault-handle.test.ts',
      'pnpm exec vitest run src/views/root-entry/ui/RootEntryPage.test.tsx',
      'pnpm test:walk',
      'pnpm docs-vault:build',
      'pnpm docs:language',
      'pnpm docs:links',
      'pnpm docs:meta && pnpm docs:move -- --check',
      'pnpm architecture:check',
      'cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test app_files_inventory --test structure_rules',
      'pnpm catalogue:check',
      'pnpm test:catalogue',
      'pnpm test:desktop:check',
      'pnpm test:desktop:runtime',
      'pnpm test:desktop:bridge',
      RUST_LINT_COMMAND,
      WINDOWS_RUST_LINT_COMMAND,
      RUST_PLAN_RULES_COMMAND,
      'pnpm desktop:check',
      // This set includes `src/views/docs-vault/**`, so the docs e2e comes with it.
      'pnpm exec playwright test tests/e2e/library/docs/docs-deeplink.spec.ts ' +
        'tests/e2e/design-audits/document-scroll-lock.spec.ts',
      // A desktop change does not verify the web, which is unattended, so the smoke test is suggested in
      // the same set.
      'pnpm exec playwright test tests/e2e/web-surface-smoke.spec.ts',
      'pnpm typecheck',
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
    for (const path of ['src-tauri/crates/vault-screens/src/open_vault/edit.rs', 'src-tauri/src/app_shell/webview_verify.rs', 'src-tauri/crates/source-library/src/project_source/screen.rs']) {
      assert.ok(commandNames(suggestFocusedChecks([path])).includes('pnpm test:desktop:bridge'), path);
    }
  });

  it('runs the native bridge tests and the readiness check for every native vault bridge file, a security surface', () => {
    const folder = 'src/shared/lib/vault-folder/native-vault';
    for (const name of ['tauri-vault-files', 'tauri-library-sources', 'tauri-map-analysis-record']) {
      const path = `${folder}/${name}.ts`;
      assert.ok(existsSync(path), path);
      const suggested = suggestFocusedChecks([path]);
      assert.ok(commandNames(suggested).includes('pnpm test:desktop:bridge'), path);
      assert.ok(commandNames(suggested).includes('pnpm desktop:check'), path);
      assert.ok(securityRow(path), path);
    }
  });

  it('names the Rust lint for Rust and Cargo changes, and for nothing else under src-tauri', () => {
    for (const path of [
      'src-tauri/src/lib.rs',
      'src-tauri/src/app_shell/act_door/tests.rs',
      'src-tauri/build.rs',
      'src-tauri/app_manifest.rs',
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
      'src-tauri/crates/agent-hosting/src/acp/session.rs',
      'src-tauri/build.rs',
      'src-tauri/app_manifest.rs',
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
    assert.deepEqual(crateTests(['src-tauri/crates/vault-index/tests/index.rs', 'src-tauri/crates/confined-files/Cargo.toml']), [
      'pnpm rust:test -p confined-files -p vault-index',
    ]);
    assert.deepEqual(crateTests(['src-tauri/src/app_shell/act_door/tests.rs']), [
      'pnpm rust:test -p ontology-atlas',
    ]);
    for (const path of ['src-tauri/crates/vault-index/README.md', 'src-tauri/crates/vault-index/clippy.toml', 'src-tauri/tauri.conf.json', 'src/shared/lib/cn.ts']) {
      assert.deepEqual(crateTests([path]), [], path);
    }
    assert.ok(
      crateTests(['src-tauri/crates/vault-screens/src/open_vault/edit.rs']).length === 0,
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

  it('runs the doc-tests of a crate that has them when it or what they are written against changes', () => {
    const docTests = (path) => commandNames(suggestFocusedChecks([path])).filter((command) => command.includes('cargo test --doc'));
    const command = 'RUSTC_BOOTSTRAP=1 cargo test --doc --manifest-path src-tauri/Cargo.toml --locked -p atlas-contract --target-dir src-tauri/target/doc-tests';
    for (const path of ['src-tauri/crates/atlas-contract/src/wrong_additions.rs', 'src-tauri/crates/atlas-contract/Cargo.toml', 'src-tauri/crates/act-door/src/caller.rs', 'src-tauri/crates/wire-shape/src/lib.rs', 'src-tauri/crates/iso-time/src/lib.rs']) {
      assert.deepEqual(docTests(path), [command], path);
    }
    assert.ok(isRustCrateTestCommand(command), 'the planner keeps it out of the lanes without a Rust toolchain');
    for (const path of ['src-tauri/crates/vault-index/src/lib.rs', 'src-tauri/crates/atlas-contract/clippy.toml', 'src-tauri/src/transports/page.rs']) {
      assert.deepEqual(docTests(path), [], path);
    }
  });

  it('names the modules that read a changed file from the disk, which Vitest cannot find by itself', () => {
    const sources = (path) => commandNames(suggestFocusedChecks([path])).find((command) => command.includes(' related ') && command.includes(path))?.split(' ') ?? [];
    assert.ok(sources('src/app/fonts.css').includes('src/app/fonts.test.ts'));
    // Every crate the program is built from, as `siteDataBuildInputs` answers.
    for (const path of ['src-tauri/crates/map-layout/src/cluster.rs', 'src-tauri/crates/vault-document/src/lib.rs']) {
      assert.ok(sources(path).includes('scripts/packaging/build-site-data.mjs'), path);
    }
    assert.ok(sources('messages/ja/library.json').includes('messages/ja.json'), 'the catalogue a part is composed into');
    assert.ok(!sources('messages/ja/library.json').includes('messages/en.json'), 'another language imports nothing of it');
    for (const path of ['src-tauri/crates/mcp-server/src/tools.rs', 'src/shared/lib/cn.ts']) {
      assert.ok(!sources(path).includes('scripts/packaging/build-site-data.mjs'), path);
    }
  });

  it('runs the tests of a crate whose Rust names a changed file, as a shared case table', () => {
    const crateTests = (paths) => commandNames(suggestFocusedChecks(paths)).filter(isRustCrateTestCommand);
    // The tests of `agent-harness` name the whole `tests/fixtures/` folder.
    assert.deepEqual(crateTests(['tests/fixtures/project-graph-hash-cases.json']), [
      'pnpm rust:test -p agent-harness -p project-source',
    ]);
    assert.deepEqual(crateTests(['src/shared/lib/project-source/agent-file-scan-protocol.ts']), ['pnpm rust:test -p agent-file-scan'], 'the types a crate writes');
    assert.deepEqual(crateTests(['src/features/any-feature/contract.ts']), ['pnpm rust:test -p ontology-atlas'], 'the types a feature writes');
    assert.deepEqual(
      crateTests(['src/features/map/ui/Map.tsx']),
      [],
      'a folder a crate names as test data (`src/features`) selects no crate',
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
      'pnpm rust:test -p source-rules',
      'pnpm exec eslint --max-warnings 0 src/app/routes/__root.tsx src/app/routes/index.tsx src/app/routes/docs.tsx',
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
      'pnpm rust:test -p source-rules',
      'pnpm exec eslint --max-warnings 0 src/views/brand-new-surface/ui/BrandNewPage.tsx src/app/routes/brand-new.tsx',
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
      'pnpm exec eslint --max-warnings 0 src/i18n/routing.ts src/i18n/locales.ts',
      'node --test scripts/lib/benchmark/construction-prompts.test.mjs',
      'pnpm typecheck',
      DESKTOP_COPY_COMMAND,
      'pnpm test:i18n:messages',
    ]);
  });

  it('starts for a text only the desktop tests that read one', () => {
    const commands = (path) => suggestFocusedChecks([path]).commands.map((row) => row.command);
    for (const part of ['messages/en/download.json', 'src/features/some-feature/messages/ko/someFeature.json']) {
      assert.ok(commands(part).includes(DESKTOP_COPY_COMMAND), part);
      assert.ok(!commands(part).includes('pnpm test:desktop:check'), part);
    }

    // The script names one folder's tests by pattern and every other file by its path.
    const whole = [...packageScriptFiles(['test:desktop:check']), ...globSync('scripts/verify-macos/verify-macos-app-launch.*.test.mjs')]
      .filter((path) => path.endsWith('.test.mjs'));
    assert.ok(whole.length > 50, 'the desktop tests were not read');
    assert.deepEqual(DESKTOP_COPY_TESTS.filter((test) => !whole.includes(test)), []);
    const namesTexts = (path) => existsSync(path) && /["'`](?:\.\.\/)*messages\//.test(readFileSync(path, 'utf8'));
    const readers = whole.filter((test) => [test, test.replace('.test.mjs', '.mjs')].some(namesTexts));
    assert.ok(readers.length > 3, 'no desktop test that reads a text was found');
    assert.deepEqual(readers.filter((test) => !DESKTOP_COPY_TESTS.includes(test)), []);
  });

  it('suggests lint when ESLint config changes', () => {
    const result = suggestFocusedChecks(['eslint.config.mjs']);

    assert.deepEqual(domainCommands(result), ['pnpm lint']);
  });

  it('suggests typecheck when TS config changes', () => {
    const result = suggestFocusedChecks(['tsconfig.json']);

    assert.deepEqual(domainCommands(result), ['pnpm typecheck']);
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

  it('runs a changed test and every unit suite that reaches a changed file through imports', () => {
    const result = suggestFocusedChecks([
      'src/shared/lib/cn.ts',
      'src/shared/lib/cn.test.ts',
      'src/widgets/docs-vault/ui/DocsVaultEditor.tsx',
    ]);
    const row = (prefix) => result.commands.find((item) => item.command.startsWith(prefix));
    assert.deepEqual(row('pnpm exec vitest run src/').paths, ['src/shared/lib/cn.test.ts']);
    assert.deepEqual(row('pnpm exec vitest related ').paths, ['src/shared/lib/cn.ts', 'src/widgets/docs-vault/ui/DocsVaultEditor.tsx']);
    assert.match(row('pnpm exec vitest related ').command, /--exclude='tests\/contract\/\*\*'/);
    assert.equal(result.commands.filter((item) => item.importGraph).length, 1);

    // Code outside src joins the Vitest rows when a suite reaches it.
    const example = suiteImportingAScript();
    const related = suggestFocusedChecks([example.script]).commands.filter((item) => item.importGraph);
    assert.equal(related.length, 1);
    assert.match(related[0].command, /^pnpm exec vitest related /);
    assert.ok(related[0].command.split(' ').includes(example.script));

    // A deleted file is gone from Vitest's graph; the suites still importing it run by name.
    const deleted = suggestFocusedChecks([], { deletedPaths: [example.script] }).commands;
    assert.ok(deleted.some((item) => item.importGraph && item.command.split(' ').includes(example.suite)));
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

  it('keeps the Git E2E on the commit detail entry, its parts and the bar', () => {
    for (const path of [
      'src/widgets/atlas-git-panel/ui/CommitDetail.tsx',
      'src/widgets/atlas-git-panel/ui/commit-detail/DocumentHistory.tsx',
      'src/views/git/ui/bar/SyncBar.tsx',
    ]) {
      const result = suggestFocusedChecks([path]);
      assert.ok(
        result.commands.some((row) => row.command.includes('tests/e2e/git')),
        `missing Git journey for ${path}`,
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
      'pnpm exec vitest run src/shared/lib/cn.test.ts',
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
      'pnpm rust:test -p ontology-atlas',
      'pnpm check:tokens',
      'pnpm exec playwright test tests/e2e/design-audits/overflow-sweep.spec.ts',
      'pnpm exec playwright test tests/e2e/site/website-page-fit.spec.ts',
      'pnpm exec playwright test tests/e2e/design-audits/responsive-overflow-audit.spec.ts',
      'pnpm exec playwright test tests/e2e/design-audits/hover-contrast.spec.ts',
      'pnpm exec playwright test tests/e2e/design-audits/focus-ring-contrast.spec.ts',
    ]);
  });

  it('runs the construction benchmark tests for every product file their prompts are read from', () => {
    for (const file of PROMPT_SOURCE_FILES) {
      const commands = commandNames(suggestFocusedChecks([file]));
      assert.ok(commands.includes('node --test scripts/lib/benchmark/construction-prompts.test.mjs'), file);
    }
  });

  it('suggests focused benchmark checks', () => {
    const result = suggestFocusedChecks([
      'scripts/benchmark/benchmark.mjs',
      'scripts/benchmark/benchmark-change-flow.mjs',
      'scripts/benchmark/benchmark-scale.mjs',
      'scripts/perf/perf-graph.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm benchmark --dry-run',
      'pnpm benchmark:change-flow --dry-run',
      'pnpm benchmark:scale --dry-run',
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
      'pnpm test:ci:impact',
      'node --test scripts/ci/check-programs.test.mjs',
      'pnpm test:checks:changed',
    ]);
  });

  it('suggests the landing tests when a module the lander is built from changes', () => {
    for (const path of ['scripts/lib/landing/pr-land/own-ci.mjs', 'scripts/lib/landing/pr-land/check-state.test.mjs', 'scripts/lib/landing/pr-land/fake-github.mjs']) {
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

  it('recommends the CI impact contract for a path the planner has no namespace for', () => {
    const planned = (path) => !commandNames(suggestFocusedChecks([path])).includes('pnpm test:ci:impact');
    for (const path of ['new-root-file.toml', 'new-folder/a.txt', '.cargo/other.toml']) {
      assert.equal(planned(path), false, `${path} fails CI's planner test, so the selector must name it`);
    }
    for (const path of ['.cargo/config.toml', 'README.md', 'glama.json', 'src/shared/lib/cn.ts']) {
      assert.equal(planned(path), true, `${path} has a namespace and needs no planner test`);
    }
  });

  it('suggests docs contracts when the shared package contract test changes', () => {
    const result = suggestFocusedChecks([
      'scripts/packaging/check-package-contracts.mjs',
      'scripts/packaging/check-package-contracts.test.mjs',
    ]);

    assert.deepEqual(domainCommands(result), [
      'pnpm test:mcp:package',
      'pnpm test:mcp:docs',
    ]);
  });

  it('formats no-change and mapped suggestions for terminal use', () => {
    assert.match(formatFocusedCheckSuggestions(suggestFocusedChecks([])), /no changed paths/);

    const output = formatFocusedCheckSuggestions(suggestFocusedChecks(['scripts/dogfood/dogfood-status.mjs']));
    assert.match(output, /\[focused-checks\] 1 changed path/);
    assert.match(output, /pnpm test:dogfood:status/);
    assert.match(output, /pnpm vault:validate/);
  });

  it('recommends the capability-claim gate too when the copy catalog changes', () => {
    // Editing the message catalogue must also suggest the desktop gate that pins capability claims,
    // not only catalogue consistency.
    const commands = commandNames(suggestFocusedChecks(['messages/ko.json']));
    assert.ok(commands.includes('pnpm test:i18n:messages'), 'the catalog consistency check is not recommended');
    assert.ok(
      commands.includes(DESKTOP_COPY_COMMAND),
      'copy changed but the capability-claim gate is not recommended',
    );
    // Idling guard — a rule that attaches to any path is noise, not a rule.
    assert.ok(
      !suggestFocusedChecks(['src/views/home/ui/HomePage.tsx']).commands.some(
        (s) => s.command === DESKTOP_COPY_COMMAND,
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
      '.githooks/commit-msg-map.mjs',
      'scripts/lib/vault/map-looks.mjs',
      '.codex/hooks/block-secret-read.sh',
      'scripts/lib/guards/git-verdict.mjs',
      '.gitignore',
    ]) {
      assert.ok(
        domainCommands(suggestFocusedChecks([path])).includes('pnpm test:claude:hooks'),
        `${path} must recommend pnpm test:claude:hooks`,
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
      cpSync(new URL('../area-crates.mjs', import.meta.url), join(scratch, 'area-crates.mjs'));
      const before = await importCheckRules(pathToFileURL(`${directory}/`));
      writeFileSync(
        join(directory, 'zz-new-area.mjs'),
        [
          'export const rules = [',
          "  { command: 'pnpm test:new-area', reason: 'new area changed', matches: [/^new-area\\//] },",
          '];',
          '',
        ].join('\n'),
      );
      const after = await importCheckRules(pathToFileURL(`${directory}/`));

      assert.deepEqual(after.rules.slice(0, -1), before.rules);
      assert.equal(after.rules.at(-1).command, 'pnpm test:new-area');
      assert.ok(after.rules.at(-1).matches[0].test('new-area/x.mjs'));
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

  it('refuses a malformed rule', () => {
    assert.throws(
      () => composeCheckRules([{ name: 'bad.mjs', module: { rules: [{ command: 'x', reason: 'y', matches: ['not-a-regexp'] }] } }]),
      /check-rules\/bad\.mjs: rules\[0\]/,
    );
  });

  it('treats a rule file as advisor and CI-planner surface', () => {
    const commands = commandNames(suggestFocusedChecks(['scripts/lib/check-rules/mcp.mjs']));
    assert.ok(commands.includes('pnpm test:checks:changed'), commands.join('\n'));
    assert.ok(commands.includes('pnpm test:ci:impact'), commands.join('\n'));
  });
});

describe('security surfaces', () => {
  it('asks for the security lens where untrusted input meets a capability', () => {
    for (const path of [
      'mcp/src/index.js',
      'src-tauri/crates/mcp-server/src/runtime.rs',
      'src-tauri/src/lib.rs',
      'src-tauri/crates/granted-vault/src/watch/read_folders.rs',
      'src-tauri/crates/confined-files/src/folder_entries.rs',
      'src-tauri/crates/confined-files/src/copy_hashing.rs',
      'src-tauri/crates/machine-calls/src/bundled_server.rs',
      'src-tauri/crates/machine-calls/src/command_output.rs',
      'src-tauri/crates/machine-calls/src/terminal_profiles.rs',
      'src-tauri/crates/machine-calls/src/home.rs',
      'src-tauri/crates/actor-kit/src/blocking.rs',
      '.github/workflows/checks.yml',
      'pnpm-lock.yaml',
      'src/shared/lib/desktop-shell/tauri-external-link.ts',
      'src/features/acp-session/model/acp-client.ts',
      'src/features/acp-session/model/permissions/permission-answer.ts',
    ]) {
      assert.match(securityRow(path)?.reason ?? '', /`security` lens/, path);
    }
  });

  it('marks, without the lens, the files where vault or agent text is rendered', () => {
    for (const path of ['src/widgets/docs-vault/ui/DocsVaultViewer.tsx', 'src/widgets/acp-chat-panel/ui/AcpChatPanel.tsx']) {
      const row = securityRow(path);
      assert.ok(row, path);
      assert.doesNotMatch(row.reason, /`security` lens/, path);
    }
  });

  it('keeps the Library screens and the model files behind them security surfaces', () => {
    for (const path of [
      'src/shared/ui/citation/citation-popover.tsx',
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

describe('node tests for a changed script', () => {
  const commandsFor = (paths) => suggestFocusedChecks(paths).commands.map((item) => item.command);

  it('suggests the tests that reach the script through another module, or start it by path', () => {
    for (const [script, test] of [
      ['scripts/benchmark/lifecycle/definitions.mjs', 'scripts/benchmark/benchmark-lifecycle.test.mjs'],
      ['scripts/vault/audit-vault-paths.mjs', 'scripts/vault/audit-vault-paths.test.mjs'],
    ]) assert.ok(commandsFor([script]).includes(`pnpm exec node --test ${test}`), script);
  });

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
    assert.ok(skipped.includes(CONTRACTS_COMMAND), 'a contract can read a comment');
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

describe('screen count coverage', () => {
  it('runs its unit test and its browser probe when either changes', () => {
    for (const path of ['scripts/design/ui-count.mjs', 'scripts/design/ui-count.test.mjs']) {
      assert.ok(existsSync(path), path);
      const commands = commandNames(suggestFocusedChecks([path]));
      assert.ok(commands.includes('pnpm test:ui:audit'), path);
      assert.ok(commands.includes('pnpm exec playwright test tests/e2e/design-audits/ui-count.spec.ts'), path);
    }
  });

  it('runs the value view unit test when it changes', () => {
    for (const path of ['scripts/design/ui-values.mjs', 'scripts/design/ui-values.test.mjs']) {
      assert.ok(existsSync(path), path);
      assert.ok(commandNames(suggestFocusedChecks([path])).includes('pnpm test:ui:audit'), path);
    }
  });
});

describe('files moved into a subfolder keep their rules', () => {
  it('checks the committed MCP catalogue, and marks the site content security policy as a security surface', () => {
    const [catalogue, policy] = ['src/shared/config/mcp/mcp-catalogue.generated.ts', 'src/shared/config/site/web-content-security-policy.ts'];
    for (const path of [catalogue, policy]) assert.ok(existsSync(path), path);
    assert.ok(commandNames(suggestFocusedChecks([catalogue])).includes('pnpm mcp:catalogue:check'));
    assert.ok(securityRow(policy));
  });

  it('marks a native bridge in a nested folder as a security surface, such as the vector search commands', () => {
    const path = 'src/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors.ts';
    assert.ok(existsSync(path), path);
    assert.ok(securityRow(path));
  });

  it('marks the folder watch bridge as a security surface and runs the folder-name proof for the vault provider', () => {
    const [watch, provider] = ['TauriVaultWatchBridge', 'LocalVaultProvider'].map((name) => `src/entities/vault-session/model/vault-provider/${name}.tsx`);
    for (const path of [watch, provider]) assert.ok(existsSync(path), path);
    assert.ok(securityRow(watch));
    assert.ok(commandNames(suggestFocusedChecks([provider])).includes('pnpm exec playwright test tests/e2e/map/map-open-folder-stays-named.spec.ts'));
  });
});
