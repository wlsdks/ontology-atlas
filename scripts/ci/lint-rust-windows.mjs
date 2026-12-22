#!/usr/bin/env node
/**
 * `pnpm rust:lint:windows [-- <cargo args>]`: the clippy run of CI's "Lint Rust on Windows"
 * (`windows-beta-check.yml`) on this computer, so code that only the Windows target compiles
 * (`cfg(windows)`, `cfg(not(unix))`, a test that only exists on Unix) is linted before a push.
 *
 * It checks the platform crates for `x86_64-pc-windows-msvc` with `-D warnings`, as CI does. On
 * macOS and Linux the build scripts of the C dependencies get `windows-c-stand-in.mjs` as their C
 * compiler, archiver and resource compiler, so the only thing to install is the Rust target. It
 * exits non-zero, naming the install command, when that target or rustup is missing. `RUST_CRATES`
 * cuts the crates to the names it lists, as in CI (`rust-test-crates.mjs`).
 */
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cratesOfSet, rustTestCrates } from './rust-test-crates.mjs';
import { STAND_IN_SWITCH } from './windows-c-stand-in.mjs';

export const WINDOWS_TARGET = 'x86_64-pc-windows-msvc';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STAND_IN = path.join(ROOT, 'scripts', 'ci', 'windows-c-stand-in.mjs');
/** Tauri's build script needs the `externalBin` file to exist; clippy never runs it, as in CI. */
const SIDECAR = path.join(ROOT, 'src-tauri', 'binaries', `ontology-atlas-mcp-${WINDOWS_TARGET}.exe`);

/** The channel `rust-toolchain.toml` pins. */
export function pinnedChannel(toolchainFile) {
  const channel = /^\s*channel\s*=\s*"([^"]+)"/m.exec(toolchainFile)?.[1];
  if (!channel) throw new Error('rust-toolchain.toml pins no channel');
  return channel;
}

export function installCommand(channel) {
  return `rustup target add --toolchain ${channel} ${WINDOWS_TARGET}`;
}

/**
 * Why the Windows target cannot be checked here, or null when it can: `rustupResult` is the
 * outcome of `rustup target list --installed --toolchain <channel>`.
 */
export function toolchainProblem(rustupResult, channel) {
  if (rustupResult.error) {
    return `rustup is not on PATH. Install it from https://rustup.rs, then run: ${installCommand(channel)}`;
  }
  if (rustupResult.status !== 0) {
    const detail = String(rustupResult.stderr || '').trim();
    return `rustup cannot list the targets of toolchain ${channel}${detail ? ` (${detail})` : ''}. Run: rustup toolchain install ${channel} --component clippy && ${installCommand(channel)}`;
  }
  const installed = String(rustupResult.stdout || '').split(/\r?\n/).map((line) => line.trim());
  if (!installed.includes(WINDOWS_TARGET)) {
    return `the Rust target ${WINDOWS_TARGET} is not installed for toolchain ${channel}. Run: ${installCommand(channel)}`;
  }
  return null;
}

/** The environment of the cargo run: on a Windows host the real tools, elsewhere the stand-in. */
export function lintEnvironment(env, { platform = process.platform, standIn = STAND_IN } = {}) {
  if (platform === 'win32') return { ...env };
  const key = WINDOWS_TARGET.replaceAll('-', '_');
  return {
    ...env,
    [`CC_${key}`]: standIn,
    [`AR_${key}`]: standIn,
    [`RC_${key}`]: standIn,
    [STAND_IN_SWITCH]: '1',
    // `cc` runs the C compiler through a person's sccache, which refuses the stand-in.
    RUSTC_WRAPPER: '',
  };
}

/** CI's clippy line for the Windows lint, with the target named and `extra` before `--`. */
export function clippyArgs(crates, extra = []) {
  return [
    'clippy',
    '--manifest-path', 'src-tauri/Cargo.toml',
    '--locked',
    '--target', WINDOWS_TARGET,
    ...crates.flatMap((name) => ['-p', name]),
    '--all-targets',
    ...extra,
    '--', '-D', 'warnings',
  ];
}

function main(argv) {
  const channel = pinnedChannel(readFileSync(path.join(ROOT, 'rust-toolchain.toml'), 'utf8'));
  const problem = toolchainProblem(
    spawnSync('rustup', ['target', 'list', '--installed', '--toolchain', channel], { cwd: ROOT, encoding: 'utf8' }),
    channel,
  );
  if (problem) {
    console.error(`[rust:lint:windows] ${problem}`);
    return 1;
  }
  if (!existsSync(SIDECAR)) {
    mkdirSync(path.dirname(SIDECAR), { recursive: true });
    closeSync(openSync(SIDECAR, 'w'));
  }
  const crates = cratesOfSet(rustTestCrates(path.join(ROOT, 'src-tauri')), 'platform', process.env.RUST_CRATES);
  if (crates.length === 0) {
    console.error('[rust:lint:windows] RUST_CRATES names no crate the Windows lint checks');
    return 1;
  }
  const extra = argv[0] === '--' ? argv.slice(1) : argv;
  const run = spawnSync('cargo', clippyArgs(crates, extra), {
    cwd: ROOT,
    env: lintEnvironment(process.env),
    stdio: 'inherit',
  });
  if (run.error) {
    console.error(`[rust:lint:windows] cannot start cargo: ${run.error.message}`);
    return 1;
  }
  return run.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
