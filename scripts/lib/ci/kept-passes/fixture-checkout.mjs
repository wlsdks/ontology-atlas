/** A small checkout in a temporary folder, for the tests of what a kept pass depends on. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createSnapshot } from './snapshot.mjs';

const FILES = {
  '.gitignore': '/out/\n/src-tauri/target/\n/node_modules/\n/messages/*.json\n/.env*\n',
  'package.json': '{}\n',
  'pnpm-lock.yaml': 'lock 1\n',
  'README.md': 'read me\n',
  'docs/note.md': 'a note\n',
  'src/app.ts': 'export const app = 1;\n',
  'src/app.test.ts': 'export {};\n',
  'playwright.config.ts': "import { TIMED_SPECS } from './tests/e2e/post-merge-specs';\nexport default { timed: TIMED_SPECS, workers: process.env.PLAYWRIGHT_WORKERS };\n",
  'tests/e2e/post-merge-specs.ts': "// [a comment].\nexport const TIMED_SPECS = [\n  'timed.spec.ts',\n] as const;\n",
  'tests/e2e/harness.ts': "import { readdirSync } from 'node:fs';\nimport path from 'node:path';\nexport const files = readdirSync(path.join(import.meta.dirname, '../../samples/shop'));\n",
  'tests/e2e/a.spec.ts': "import { files } from './harness';\nfiles; process.env.SHOTS;\n",
  'tests/e2e/b.spec.ts': "import './harness';\n",
  'tests/e2e/timed.spec.ts': "import './harness';\n",
  'tests/e2e/clock.spec.ts': 'await page.evaluate(() => performance.now());\n',
  'tests/e2e/frames.spec.ts': 'const tick = () => { requestAnimationFrame(tick); };\n',
  'tests/e2e/elapsed.spec.ts': "const from = Date.now();\nawait page.goto('/');\nexpect(Date.now() - from).toBeLessThan(5_000);\n",
  'tests/e2e/sampler.ts': 'export const sample = () => performance.now();\n',
  'tests/e2e/judged.spec.ts': "import { sample } from './sampler';\nexpect(sample()).toBeLessThan(5_000);\n",
  'tests/e2e/settle.ts': 'export const until = () => performance.now() + 5_000;\n',
  'tests/e2e/paced.spec.ts': "import { until } from './settle';\nuntil(); requestAnimationFrame(resolve);\n",
  'scripts/lib/spawn-with-input.mjs': "import { spawnSync } from 'node:child_process';\nexport const spawnWithInput = (command, args) => spawnSync(command, args);\n",
  'tests/e2e/asked.spec.ts': "import { spawnWithInput } from '../../scripts/lib/spawn-with-input.mjs';\nspawnWithInput(siteDataProgramPath(root), ['layout']);\n",
  'tests/e2e/opened.spec.ts': "import { spawnWithInput } from '../../scripts/lib/spawn-with-input.mjs';\nspawnWithInput('open', []);\n",
  'tests/e2e/program.spec.ts': "import { execFileSync } from 'node:child_process';\nexecFileSync('open', []);\n",
  'tests/e2e/lost.spec.ts': "import './gone';\n",
  'tests/e2e/history.spec.ts': "import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['log']);\n",
  'samples/shop/cart.md': 'a cart\n',
  'scripts/web/serve-built-folder.mjs': 'export {};\n',
  'scripts/ci/rust-test.mjs': 'export {};\n',
  'scripts/packaging/build-mcp-binary.mjs': 'export {};\n',
  'node_modules/.pnpm/lock.yaml': 'installed 1\n',
  'out/index.html': 'site\n',
  'out/.build-inputs': 'stamp 1\n',
  'src-tauri/target/desktop-frontend/index.html': 'app\n',
  'rust-toolchain.toml': '[toolchain]\nchannel = "1"\n',
  '.cargo/config.toml': '[build]\n',
  'src-tauri/Cargo.toml': '[workspace]\n',
  'src-tauri/Cargo.lock': 'version = 4\n',
  'src-tauri/.config/nextest.toml': 'retries = 1\n',
  'src-tauri/crates/base/Cargo.toml': '[package]\nname = "base"\n',
  'src-tauri/crates/base/src/lib.rs': 'pub fn base() -> &\'static str { include_str!("../../../../tests/fixtures/compiled.json") }\n',
  'src-tauri/crates/base/tests/own.rs': 'const OWN: &str = include_str!("../../../../tests/fixtures/base-only.json");\n',
  'src-tauri/crates/user/Cargo.toml': '[package]\nname = "user"\n',
  'src-tauri/crates/user/src/lib.rs': 'pub fn user() { std::env::var("USER_MODE").ok(); }\n',
  'src-tauri/crates/user/tests/reads.rs':
    'fn read() { std::fs::read(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tests/fixtures/read.json")); }\n',
  'src-tauri/crates/alone/Cargo.toml': '[package]\nname = "alone"\n',
  'src-tauri/crates/alone/src/lib.rs': 'pub fn alone() {}\n',
  'src-tauri/crates/climber/Cargo.toml': '[package]\nname = "climber"\n',
  'src-tauri/crates/climber/src/lib.rs':
    'fn root() -> std::path::PathBuf { std::path::Path::new(env!("CARGO_MANIFEST_DIR")).ancestors().nth(3).unwrap().into() }\n',
  'tests/fixtures/compiled.json': '1\n',
  'tests/fixtures/base-only.json': '1\n',
  'tests/fixtures/read.json': '1\n',
};

/** What `cargo metadata` would say of the four crates. */
export const GRAPH = {
  packages: [
    { name: 'base', deps: [] }, { name: 'user', deps: ['base'] }, { name: 'alone', deps: [] }, { name: 'climber', deps: [] },
  ].map((pkg) => ({ ...pkg, named: [], dir: `src-tauri/crates/${pkg.name}` })),
};

const IGNORED = /^(?:\.git|out|src-tauri\/target|node_modules|\.env[^/]*)(?:\/|$)|^messages\/[^/]+\.json$/;

/** The snapshot Git would give, read without starting it. */
export function diskSnapshot({ root, head = 'one' }) {
  const files = new Map();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name).slice(root.length + 1);
    if (entry.isFile() && !IGNORED.test(path)) files.set(path, readFileSync(join(root, path), 'utf8'));
  }
  return createSnapshot({ root, files, tree: JSON.stringify([...files].sort()), head });
}

export async function checkout(run) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'kept-passes-')));
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  try {
    for (const [path, text] of Object.entries(FILES)) write(path, text);
    return await run({ root, write, restore: (path) => write(path, FILES[path]) });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
