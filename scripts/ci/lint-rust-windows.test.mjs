import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  WINDOWS_TARGET,
  clippyArgs,
  installCommand,
  lintEnvironment,
  pinnedChannel,
  toolchainProblem,
} from './lint-rust-windows.mjs';
import { STAND_IN_SWITCH, standInAnswer } from './windows-c-stand-in.mjs';

const STAND_IN = fileURLToPath(new URL('./windows-c-stand-in.mjs', import.meta.url));

describe('pnpm rust:lint:windows', () => {
  it('runs the clippy line of CI\'s Windows lint job with the Windows target named', () => {
    const workflow = readFileSync(new URL('../../.github/workflows/windows-beta-check.yml', import.meta.url), 'utf8');
    const ciLine = /\n\s+- name: Lint Rust with clippy\n[\s\S]*?\n\s+run: (cargo clippy [^\n]+)/.exec(workflow)?.[1];
    assert.ok(ciLine, 'windows-beta-check.yml has a "Lint Rust with clippy" step');
    const expected = ciLine
      .replace('$(node scripts/ci/rust-test-crates.mjs --set=platform)', '-p app -p crate-a')
      .replace('--locked', `--locked --target ${WINDOWS_TARGET}`);
    assert.equal(['cargo', ...clippyArgs(['app', 'crate-a'])].join(' '), expected);
    assert.deepEqual(clippyArgs(['app'], ['-j', '6']).slice(-6), ['--all-targets', '-j', '6', '--', '-D', 'warnings']);
  });

  it('reads the pinned channel and names it in the install command', () => {
    const channel = pinnedChannel(readFileSync(new URL('../../rust-toolchain.toml', import.meta.url), 'utf8'));
    assert.match(channel, /^\d+\.\d+\.\d+$/);
    assert.equal(installCommand('1.100.0'), 'rustup target add --toolchain 1.100.0 x86_64-pc-windows-msvc');
    assert.throws(() => pinnedChannel('[toolchain]\n'), /pins no channel/);
  });

  it('fails with the install command when rustup, the toolchain or the target is missing, and never passes silently', () => {
    const missingRustup = toolchainProblem({ error: new Error('spawn rustup ENOENT') }, '1.100.0');
    assert.match(missingRustup, /rustup is not on PATH/);
    assert.ok(missingRustup.endsWith(installCommand('1.100.0')));
    const missingToolchain = toolchainProblem({ status: 1, stderr: "toolchain '1.100.0' is not installed" }, '1.100.0');
    assert.match(missingToolchain, /rustup toolchain install 1\.100\.0 --component clippy && rustup target add/);
    const missingTarget = toolchainProblem({ status: 0, stdout: 'aarch64-apple-darwin\n' }, '1.100.0');
    assert.ok(missingTarget.endsWith(installCommand('1.100.0')));
    assert.equal(toolchainProblem({ status: 0, stdout: `aarch64-apple-darwin\n${WINDOWS_TARGET}\n` }, '1.100.0'), null);
  });

  it('hands the stand-in to the Windows target\'s build scripts away from Windows, and the real tools on Windows', () => {
    const env = lintEnvironment({ PATH: '/bin', RUSTC_WRAPPER: 'sccache' }, { platform: 'darwin', standIn: '/repo/stand-in.mjs' });
    for (const tool of ['CC', 'AR', 'RC']) assert.equal(env[`${tool}_x86_64_pc_windows_msvc`], '/repo/stand-in.mjs');
    assert.equal(env[STAND_IN_SWITCH], '1');
    assert.equal(env.PATH, '/bin');
    assert.equal(env.RUSTC_WRAPPER, '', 'no compiler cache stands in front of the stand-in');
    assert.deepEqual(lintEnvironment({ PATH: 'C:\\bin' }, { platform: 'win32' }), { PATH: 'C:\\bin' });
  });
});

describe('the Windows C stand-in', () => {
  it('answers the probes of cc and embed-resource as clang and llvm-rc', () => {
    assert.equal(standInAnswer(['-E', 'detect_compiler_family.c']).stdout.includes('"clang"'), true);
    assert.equal(standInAnswer(['-?']).code, 1, 'cl-style flags are refused, so cc keeps GNU-style -o');
    const banner = standInAnswer(['-V', '/?']);
    assert.match(banner.stdout, /^OVERVIEW: LLVM Resource Converter/);
    assert.match(banner.stdout, /no-preprocess/);
  });

  it('names the object, archive or resource each invocation asks for', () => {
    assert.deepEqual(standInAnswer(['--target=x86_64-pc-windows-msvc', '-o', 'out/a.o', '-c', 'a.c']).touch, ['out/a.o']);
    assert.deepEqual(standInAnswer(['-oout/b.o', '-c', 'b.c']).touch, ['out/b.o']);
    assert.deepEqual(standInAnswer(['-out:/t/libring.lib', '-nologo', 'a.o']).touch, ['/t/libring.lib']);
    assert.deepEqual(standInAnswer(['/fo', '/t/resource.lib', '/C', '65001', '--', 'r.rc']).touch, ['/t/resource.lib']);
  });

  it('writes empty outputs only when the lint arms it', () => {
    const folder = mkdtempSync(join(tmpdir(), 'windows-c-stand-in-'));
    try {
      const object = join(folder, 'a.o');
      const unarmed = spawnSync(process.execPath, [STAND_IN, '-o', object, '-c', 'a.c'], {
        encoding: 'utf8',
        env: { ...process.env, [STAND_IN_SWITCH]: '' },
      });
      assert.equal(unarmed.status, 2);
      assert.match(unarmed.stderr, /rust:lint:windows/);
      assert.equal(existsSync(object), false);
      const armed = spawnSync(process.execPath, [STAND_IN, '-o', object, '-c', 'a.c'], {
        encoding: 'utf8',
        env: { ...process.env, [STAND_IN_SWITCH]: '1' },
      });
      assert.equal(armed.status, 0);
      assert.equal(readFileSync(object, 'utf8'), '');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
