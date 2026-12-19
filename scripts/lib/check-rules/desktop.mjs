/** The macOS app: readiness, ACP registry, performance budgets, runtime split, and the native vault bridge. */
import { readFileSync } from 'node:fs';

/**
 * A panic in a Tauri sync command runs on the main thread and aborts the app, so `unwrap`, slice
 * indexing and `panic!` in non-test Rust are findings (`[workspace.lints.clippy]` in
 * `src-tauri/Cargo.toml`). The sidecar is built first for the same reason as `test:desktop:bridge`.
 * `windows-beta-check.yml` runs rustfmt once on Linux, clippy on macOS, and clippy over the crates
 * that branch on the OS on Windows (`scripts/ci/rust-test-crates.mjs`); the Linux
 * gates runner cannot compile the crate, so the CI planner keeps this command out of its lanes.
 */
export const RUST_LINT_COMMAND =
  'pnpm mcp:build-binary && cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets -- -D warnings && cargo fmt --manifest-path src-tauri/Cargo.toml --all --check';

/**
 * The Windows half of that lint, from this computer: clippy for `x86_64-pc-windows-msvc` over the
 * crates `windows-beta-check.yml` lints on Windows. It runs on every Rust change, as CI's does: a
 * file with no OS branch can still leave code that only `cfg(unix)` callers use dead on Windows.
 */
export const WINDOWS_RUST_LINT_COMMAND = 'pnpm rust:lint:windows';

const RUST_LINT_INPUTS = [
  /^src-tauri\/(?:src|crates)\/.+\.rs$/,
  /^src-tauri\/build\.rs$/,
  /^src-tauri\/(?:Cargo\.(?:toml|lock)|clippy\.toml)$/,
  /^rust-toolchain\.toml$/,
  /^src-tauri\/crates\/[^/]+\/(?:Cargo\.toml|tests\/.+\.rs)$/,
];

/** cargo-nextest on `src-tauri/Cargo.toml` (`scripts/ci/rust-test.mjs`), as CI runs the tests. */
const RUST_TEST = 'pnpm rust:test';
const APP_PACKAGE = 'ontology-atlas';
const CRATE_FILE = /^src-tauri\/crates\/([^/]+)\/(?!.*\.md$)(?!clippy\.toml$).+$/;
const APP_FILE = /^src-tauri\/(?:src\/.+\.rs|build\.rs)$/;
const PACKAGE_NAME = /^\[package\]\s*$[\s\S]*?^\s*name\s*=\s*"([^"]+)"/m;

/**
 * The Rust test row for the workspace packages a change reaches: each file under
 * `src-tauri/crates/<folder>/` (prose and the lint file aside) selects the package its manifest
 * names, a Rust file of the app selects the app, whose build needs the MCP sidecar first, and any
 * other file selects the packages `readersOf` gives for it (`rust-named-paths.mjs`: the packages
 * whose Rust names it, such as a shared case table).
 * Null when no package is selected. Crates that depend on a selected one are left to
 * `windows-beta-check.yml`, which tests them with the change on every OS; clippy above compiles
 * them here either way.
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
    command: `${packages.has(APP_PACKAGE) ? 'pnpm mcp:build-binary && ' : ''}${RUST_TEST} ${selection}`,
    reason: 'Rust crate or a file its Rust names changed — run the tests of each workspace package it reaches',
    paths: selecting,
  };
}

/** Whether `command` is a row of `rustCrateTestRow`, which needs a native toolchain. */
export function isRustCrateTestCommand(command) {
  return new RegExp(`^(?:pnpm mcp:build-binary && )?${RUST_TEST}(?: -p [a-z0-9_-]+)+$`).test(command);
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
      /^scripts\/lib\/web\/(?:built-folders|website-only-files)\.mjs$/,
      /^scripts\/verify-macos\/verify-macos-app-launch(?:\.[^/]+)?\.mjs$/,
      /^scripts\/lib\/verify-macos\/[^/]+\.mjs$/,
      /^src-tauri\/src\/webview_verify\/[^/]+\.js$/,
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
    reason: 'ACP launch identity, isolation boundary, or release wiring changed',
    matches: [
      /^scripts\/registry-snapshots\/build-acp-registry\.(?:mjs|test\.mjs)$/,
      /^src-tauri\/src\/acp-registry\.json$/,
      /^src-tauri\/src\/acp\.rs$/,
      /^src-tauri\/src\/acp\/.+\.rs$/,
      /^\.github\/workflows\/release-macos\.yml$/,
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
      /^src-tauri\/src\/(?:lib\.rs|acp\/(?:runtime|session)\.rs|(?:app_shell|project_source|vault|webview_verify)\/[^/]+\.rs|vault\/(?:index\/rows|temporary_files\/[^/]+)\.rs)$/,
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
    reason: 'Rust changed — lint the code only the Windows target compiles, as CI\'s Windows lint does',
    matches: [...RUST_LINT_INPUTS, /^scripts\/ci\/(?:lint-rust-windows|windows-c-stand-in|rust-test-crates)\.mjs$/],
  },
  {
    order: 377,
    command: 'pnpm exec vitest run tests/contract/ci-gates/rust-doc-tests.contract.test.ts tests/contract/ci-gates/unread-rust-code.contract.test.ts',
    reason: 'Rust source or a library manifest changed: a doc example no job compiles, a public item no shipped code names and a dependency its crate never names are refused',
    matches: RUST_LINT_INPUTS,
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

export const directTests = {
  script: [
    ['scripts/brand/build-brand-assets.mjs', 'scripts/brand/build-brand-raster.test.mjs'],
    ['scripts/brand/build-brand-raster.mjs', 'scripts/brand/build-brand-raster.test.mjs'],
    ['scripts/brand/brand-raster-page.html', 'scripts/brand/build-brand-raster.test.mjs'],
    ['scripts/brand/build-traveler-sprites.mjs', 'scripts/brand/build-brand-raster.test.mjs'],
    ['scripts/ci/lint-rust-windows.mjs', 'scripts/ci/lint-rust-windows.test.mjs'],
    ['scripts/ci/lint-rust-windows.test.mjs', 'scripts/ci/lint-rust-windows.test.mjs'],
    ['scripts/ci/windows-c-stand-in.mjs', 'scripts/ci/lint-rust-windows.test.mjs'],
    ['scripts/desktop/check-desktop-readiness.mjs', 'scripts/desktop/check-desktop-readiness.test.mjs'],
    ['scripts/desktop/check-desktop-readiness.test.mjs', 'scripts/desktop/check-desktop-readiness.test.mjs'],
    ['scripts/desktop/desktop-doctor.mjs', 'scripts/desktop/desktop-doctor.test.mjs'],
    ['scripts/desktop/desktop-doctor.test.mjs', 'scripts/desktop/desktop-doctor.test.mjs'],
    ['scripts/desktop/desktop-smoke.mjs', 'scripts/desktop/desktop-smoke.test.mjs'],
    ['scripts/desktop/desktop-smoke.test.mjs', 'scripts/desktop/desktop-smoke.test.mjs'],
    ['scripts/desktop/check-app-folder.mjs', 'scripts/desktop/check-app-folder.test.mjs'],
    ['scripts/desktop/check-app-folder.test.mjs', 'scripts/desktop/check-app-folder.test.mjs'],
    ['scripts/verify-windows/verify-windows-app-launch.mjs', 'scripts/verify-windows/verify-windows-app-launch.test.mjs'],
    ['scripts/verify-windows/verify-windows-app-launch.test.mjs', 'scripts/verify-windows/verify-windows-app-launch.test.mjs'],
    ['scripts/lib/macos-artifact/macos-dmg-layout.mjs', 'scripts/lib/macos-artifact/macos-dmg-layout.test.mjs'],
    ['scripts/lib/macos-artifact/macos-dmg-layout.test.mjs', 'scripts/lib/macos-artifact/macos-dmg-layout.test.mjs'],
    ['scripts/lib/macos-artifact/bundle-languages.mjs', 'scripts/lib/macos-artifact/bundle-languages.test.mjs'],
    ['scripts/lib/macos-artifact/bundle-languages.test.mjs', 'scripts/lib/macos-artifact/bundle-languages.test.mjs'],
    ['scripts/lib/desktop-release/redact-command.mjs', 'scripts/lib/desktop-release/redact-command.test.mjs'],
    ['scripts/lib/desktop-release/redact-command.test.mjs', 'scripts/lib/desktop-release/redact-command.test.mjs'],
    ['scripts/download/gateway-capture/capture-context.mjs', 'scripts/download/gateway-capture/gateway-capture.test.mjs'],
    ['scripts/download/gateway-capture/fake-filesystem.mjs', 'scripts/download/gateway-capture/gateway-capture.test.mjs'],
    ['scripts/download/gateway-capture/native-bridge.mjs', 'scripts/download/gateway-capture/gateway-capture.test.mjs'],
    ['scripts/download/gateway-capture/repo-history.mjs', 'scripts/download/gateway-capture/gateway-capture.test.mjs'],
    ['scripts/download/gateway-capture/sample-library.mjs', 'scripts/download/gateway-capture/gateway-capture.test.mjs'],
    ['scripts/download/gateway-capture/gateway-capture.test.mjs', 'scripts/download/gateway-capture/gateway-capture.test.mjs'],
  ],
};
