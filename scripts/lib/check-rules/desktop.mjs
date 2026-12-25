/** The macOS app: readiness, ACP registry, performance budgets, runtime split, and the native vault bridge. */
import { readFileSync } from 'node:fs';

import { docTestRules } from './rust-doc-tests.mjs';

/**
 * A panic in a Tauri sync command runs on the main thread and aborts the app, so `unwrap`, slice
 * indexing and `panic!` in non-test Rust are findings (`[workspace.lints.clippy]` in
 * `src-tauri/Cargo.toml`).
 * `windows-beta-check.yml` runs rustfmt once on Linux, clippy on macOS, and clippy over the crates
 * that branch on the OS on Windows (`scripts/ci/rust-test-crates.mjs`); the Linux
 * gates runner cannot compile the crate, so the CI planner keeps this command out of its lanes.
 * `cargo fmt` follows `mod` lines and none that a macro writes, so rustfmt is given the files
 * `act_door::operations!` lists.
 */
export const RUST_LINT_COMMAND =
  "cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets -- -D warnings && cargo fmt --manifest-path src-tauri/Cargo.toml --all --check && rustfmt --edition 2024 $(find src-tauri/src src-tauri/crates -path '*/operations/*.rs') --check";

/**
 * The Windows half of that lint, from this computer: clippy for `x86_64-pc-windows-msvc` over the
 * crates the whole run in `windows-beta-check.yml` lints on Windows. It runs on every Rust change: a
 * file with no OS branch can still leave code that only `cfg(unix)` callers use dead on Windows.
 */
export const WINDOWS_RUST_LINT_COMMAND = 'pnpm rust:lint:windows';

const RUST_LINT_INPUTS = [
  /^src-tauri\/(?:src|crates)\/.+\.rs$/,
  /^src-tauri\/(?:build|app_manifest)\.rs$/,
  /^src-tauri\/(?:Cargo\.(?:toml|lock)|clippy\.toml)$/,
  /^rust-toolchain\.toml$/,
  /^\.cargo\/config\.toml$/,
  /^src-tauri\/crates\/[^/]+\/(?:Cargo\.toml|tests\/.+\.rs)$/,
];

/**
 * The Rust CI planner's own rules, such as every file a portable crate reads starting
 * `windows-beta-check.yml` on a pull request. `Plan Rust checks` runs them on every run of that workflow; `cargo metadata`
 * reads the workspace, so the CI planner keeps this command out of its lanes too.
 */
export const RUST_PLAN_RULES_COMMAND = 'node --test scripts/ci/rust-test-crates.test.mjs scripts/ci/rust-impact.test.mjs';

/**
 * Every check of the operation catalogue at once. It compiles the app's tests, which CI's gates lane
 * cannot, and CI runs each part in a lane of its own.
 */
export const CATALOGUE_CHECK_COMMAND = 'pnpm catalogue:check';

/** cargo-nextest on `src-tauri/Cargo.toml` (`scripts/ci/rust-test.mjs`), as CI runs the tests. */
const RUST_TEST = 'pnpm rust:test';
const APP_PACKAGE = 'ontology-atlas';
const CRATE_FILE = /^src-tauri\/crates\/([^/]+)\/(?!.*\.md$)(?!clippy\.toml$).+$/;
const APP_FILE = /^src-tauri\/(?:src\/.+|build|app_manifest)\.rs$/;
const PACKAGE_NAME = /^\[package\]\s*$[\s\S]*?^\s*name\s*=\s*"([^"]+)"/m;

/**
 * The Rust test row for the workspace packages a change reaches: each file under
 * `src-tauri/crates/<folder>/` (prose and the lint file aside) selects the package its manifest
 * names, a Rust file of the app selects the app, whose build needs the MCP sidecar first, and any
 * other file selects the packages `readersOf` gives for it (`rust-named-paths.mjs`: the packages
 * whose Rust reads it, as CI's plan decides).
 * Null when no package is selected. Crates that depend on a selected one are left to
 * `windows-beta-check.yml`: the portable ones run on the pull request, the others in main's whole run
 * after the merge; clippy above compiles them here either way.
 */
export function rustCrateTestRow(
  paths,
  { readManifest = (path) => readFileSync(path, 'utf8'), readersOf = () => [] } = {},
) {
  const packages = new Set();
  const selecting = [];
  for (const path of paths) {
    const folder = CRATE_FILE.exec(path)?.[1];
    let names = [];
    if (folder) {
      try {
        const name = PACKAGE_NAME.exec(readManifest(`src-tauri/crates/${folder}/Cargo.toml`))?.[1];
        names = name ? [name] : [];
      } catch {
        names = [];
      }
    } else if (APP_FILE.test(path)) names = [APP_PACKAGE];
    else names = readersOf(path);
    if (names.length === 0) continue;
    for (const name of names) packages.add(name);
    selecting.push(path);
  }
  if (packages.size === 0) return null;
  const selection = [...packages].sort().map((name) => `-p ${name}`).join(' ');
  return {
    command: `${RUST_TEST} ${selection}`,
    reason: 'Rust crate or a file its Rust names changed — run the tests of each workspace package it reaches',
    paths: selecting,
  };
}

/** Whether `command` runs a crate's own tests, a row of `rustCrateTestRow` or its doc-tests: each needs a native toolchain. */
export function isRustCrateTestCommand(command) {
  return docTestRules.some((rule) => rule.command === command) || new RegExp(`^${RUST_TEST}(?: -p [a-z0-9_-]+)+$`).test(command);
}

export const rules = [
  {
    order: 310,
    command: 'pnpm test:desktop:check',
    reason: 'desktop readiness checker contract changed',
    matches: [
      /^scripts\/desktop\/check-desktop-readiness\.(?:mjs|test\.mjs)$/,
      /^scripts\/desktop\/desktop-doctor\.(?:mjs|test\.mjs)$/,
      /^scripts\/desktop\/desktop-smoke\.(?:mjs|test\.mjs)$/,
      /^scripts\/desktop\/check-app-folder\.(?:mjs|test\.mjs)$/,
      /^scripts\/verify-windows\/[^/]+\.mjs$/,
      /^scripts\/release\/appimage\/[^/]+\.(?:sh|mjs)$/,
      /^scripts\/lib\/web\/(?:built-folders|website-only-files)\.mjs$/,
      /^scripts\/verify-macos\/verify-macos-app-launch(?:\.[^/]+)?\.mjs$/,
      /^scripts\/lib\/verify-macos\/[^/]+\.mjs$/,
      /^src-tauri\/src\/app_shell\/webview_verify\/[^/]+\.js$/,
      /^scripts\/verify-macos\/verify-macos-dmg\.mjs$/,
      /^scripts\/verify-macos\/verify-macos-install-smoke\.mjs$/,
      /^scripts\/lib\/macos-artifact\/macos-dmg-layout\.(?:mjs|test\.mjs)$/,
      /^scripts\/lib\/desktop-release\/redact-command\.(?:mjs|test\.mjs)$/,
      /^scripts\/download\/check-macos-download-release\.mjs$/,
      /^scripts\/desktop-release\/build-updater-manifest\.(?:mjs|test\.mjs)$/,
      /^scripts\/desktop-release\/check-macos-release-status\.(?:mjs|test\.mjs)$/,
      /^scripts\/desktop-release\/release-status\/[^/]+\.mjs$/,
      /^scripts\/download\/stage-macos-release-assets\.(?:mjs|test\.mjs)$/,
      /^scripts\/download\/gateway-capture\/[^/]+\.mjs$/,
      /^\.github\/workflows\/deploy-pages\.yml$/,
    ],
  },
  {
    order: 330,
    command: 'pnpm acp:registry:check',
    // It compares with a registry others publish to, so it judges the day, not a change: main's
    // checks ask it (`acp-registry.yml`) and so does a release. A change asks only when it is the refresh.
    reason: 'the bundled ACP registry or its generator changed',
    matches: [
      /^scripts\/registry-snapshots\/build-acp-registry\.(?:mjs|test\.mjs)$/,
      /^src-tauri\/crates\/agent-setup\/src\/acp-registry\.json$/,
    ],
  },
  {
    order: 340,
    // The no-build half of this budget is tests/contract/vault-data/bundled-vault-budget.contract.test.ts.
    command: 'pnpm build:unless-built && pnpm desktop:perf',
    reason: 'bundled vault data or the desktop performance budget surface changed — re-measure the static budgets',
    matches: [
      /^src\/entities\/docs-vault\/data\//,
      /^scripts\/docs-vault\/(?:build-docs-vault\.mjs|generator\/[^/]+\.mjs)$/,
      /^scripts\/desktop\/check-desktop-performance\.(?:mjs|test\.mjs)$/,
      /^src\/entities\/docs-vault\/lib\/bundled-vault\/static-(?:vault-source|headings)\.ts$/,
    ],
  },
  {
    order: 350,
    command: 'pnpm test:desktop:runtime',
    reason: 'hosted-vs-installed desktop runtime split changed',
    matches: [
      /^src\/views\/docs-vault\/lib\/persistence(?:\.test)?\.ts$/,
      /^src\/views\/root-entry\/ui\/RootEntryPage(?:\.test)?\.tsx$/,
      /^src\/widgets\/app-settings-menu\/ui\/AppSettingsMenu(?:\.test)?\.tsx$/,
    ],
  },
  // The app's test build needs the gitignored MCP sidecar binary; `test:desktop:bridge` builds it first.
  {
    order: 370,
    command: 'pnpm test:desktop:bridge',
    reason: 'native macOS vault bridge changed',
    matches: [
      /^src\/shared\/lib\/vault-folder\/native-vault\/tauri-[a-z-]+(?:\.test)?\.ts$/,
      /^src-tauri\/src\/(?:lib|app_shell\/(?:webview_verify\/)?[^/]+)\.rs$/,
      /^src-tauri\/crates\/vault-screens\/src\/open_vault\/(?:document_answers|edit|for_you|history_stamp|map_analysis_record|recorded_unknowns)\.rs$/,
      /^src-tauri\/crates\/granted-vault\/src\/(?:[^/]+|temporary_files\/[^/]+)\.rs$/,
      /^src-tauri\/crates\/vault-search\/src\/[^/]+\.rs$/,
      /^src-tauri\/crates\/agent-hosting\/src\/acp\/(?:clearing|session)\.rs$/,
      /^src-tauri\/crates\/agent-setup\/src\/(?:runtime|install\/setup\/commands)\.rs$/,
      /^src-tauri\/crates\/source-library\/src\/project_source(?:\/[^/]+)?\.rs$/,
      /^src-tauri\/Cargo\.(?:toml|lock)$/,
    ],
  },
  {
    order: 375,
    command: RUST_LINT_COMMAND,
    reason: 'Rust source or Cargo manifest changed — a panic in a Tauri command aborts the app',
    matches: RUST_LINT_INPUTS,
  },
  {
    order: 376,
    command: WINDOWS_RUST_LINT_COMMAND,
    reason: 'Rust changed — lint the code only the Windows target compiles, which CI does only up to four hours after the merge',
    matches: [...RUST_LINT_INPUTS, /^scripts\/(?:ci\/(?:lint-rust-windows|windows-c-stand-in|rust-test-crates)|lib\/area-crates)\.mjs$/],
  },
  {
    order: 377,
    command: RUST_PLAN_RULES_COMMAND,
    reason: 'Rust or its workflow changed — every file a portable crate reads must start the Rust workflow on a pull request',
    matches: [...RUST_LINT_INPUTS, /^\.github\/workflows\/windows-beta-check\.yml$/, /^scripts\/ci\/rust-(?:impact|test-crates)(?:\.test)?\.mjs$/],
  },
  ...docTestRules,
  {
    order: 238,
    command: CATALOGUE_CHECK_COMMAND,
    reason: 'an operation, its domain\'s list, the contract the page reads or a check of them changed — every operation is listed, named, typed for the page and closed to unknown fields',
    matches: [
      /^src-tauri\/(?:src|crates\/[^/]+\/src)\/(?:.+\/)?operations(?:\.rs|\/.+\.rs)$/,
      /^src-tauri\/src\/(?:lib|features(?:\/.+)?|transports(?:\/.+)?)\.rs$/,
      /^src-tauri\/crates\/(?:act-door|atlas-contract)\/.+\.rs$/,
      /^src-tauri\/shrinking-lists\.toml$/,
      /^src\/(?:shared\/contract\/|features\/[^/]+\/contract\.ts$)/,
      /^tests\/contract\/architecture\/(?:page-bridges\.contract\.test\.ts|wire-types\.json)$/,
      /^scripts\/catalogue\/(?:check|contract|wire-types)\.mjs$/,
    ],
  },
  {
    order: 380,
    command: 'pnpm desktop:check',
    reason: 'macOS desktop readiness inputs changed',
    matches: [
      /^scripts\/desktop\/check-desktop-readiness\.(?:mjs|test\.mjs)$/,
      /^scripts\/quality\/source-language\/(?:inventory|source-paths)\.mjs$/,
      /^scripts\/desktop\/desktop-doctor\.(?:mjs|test\.mjs)$/,
      /^scripts\/desktop\/desktop-smoke\.(?:mjs|test\.mjs)$/,
      /^scripts\/verify-macos\/verify-macos-dmg\.mjs$/,
      /^scripts\/verify-macos\/verify-macos-install-smoke\.mjs$/,
      /^scripts\/lib\/macos-artifact\/macos-dmg-layout\.(?:mjs|test\.mjs)$/,
      /^scripts\/lib\/desktop-release\/redact-command\.(?:mjs|test\.mjs)$/,
      /^scripts\/download\/check-macos-download-release\.mjs$/,
      /^scripts\/download\/stage-macos-release-assets\.(?:mjs|test\.mjs)$/,
      /^docs\/DESKTOP-MACOS\.md$/,
      /^src\/views\/docs-vault\/lib\/persistence(?:\.test)?\.ts$/,
      /^src\/entities\/vault-session\/model\/local-vault\/(?:use-vault-choice|vault-sidecars)\.ts$/,
      /^src\/shared\/lib\/vault-folder\/native-vault\/tauri-[a-z-]+(?:\.test)?\.ts$/,
      /^src\/views\/root-entry\/ui\/RootEntryPage(?:\.test)?\.tsx$/,
      /^src\/views\/docs-vault\/ui\/DocsVault(?:Page|Header|DocumentPane|Sidebar)\.tsx$/,
      /^src\/views\/docs-vault\/model\/[^/]+\.tsx?$/,
      /^src\/widgets\/app-settings-menu\/ui\/AppSettingsMenu(?:\.test)?\.tsx$/,
      /^\.github\/workflows\/deploy-pages\.yml$/,
      /^src-tauri\//,
      /^package\.json$/,
      /^vite\.config\.ts$/,
    ],
  },
  {
    order: 315,
    command: 'node --test scripts/desktop/check-release-ci-runs.test.mjs scripts/desktop-release/check-release-full-checks.test.mjs',
    reason: 'the arguments, run reading or waiting both release CI-verdict gates share changed',
    matches: [/^scripts\/desktop-release\/release-run-gate\.mjs$/],
  },
];
