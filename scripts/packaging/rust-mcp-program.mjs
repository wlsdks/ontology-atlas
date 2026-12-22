/**
 * Where the Rust MCP program is built, where the app bundle and the launcher look for it, and what
 * a build says when the toolchain is not the pinned one. `build-mcp-binary.mjs` and the bundle and
 * image builders share these; the launcher `mcp/src/index.js` repeats the sidecar path rule because
 * it imports nothing, and `rust-mcp-program.test.mjs` holds the two equal.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { MCP_BINARY_NAME, MCP_BINARY_OUTPUT_DIR } from '../lib/packaging/mcp-binary.mjs';

export const CARGO_PACKAGE = 'mcp-server';
/** The Cargo binary is named apart from the sidecar: Tauri's build copies the sidecar to `target/<profile>/ontology-atlas-mcp`. */
const CARGO_BINARY = 'ontology-atlas-mcp-rust';

/** Node's platform and architecture, as one word each, to the Rust target the program is built for. */
const TRIPLE_BY_HOST = Object.freeze({
  'darwin arm64': 'aarch64-apple-darwin',
  'darwin x64': 'x86_64-apple-darwin',
  'win32 x64': 'x86_64-pc-windows-msvc',
  'linux x64': 'x86_64-unknown-linux-gnu',
  'linux arm64': 'aarch64-unknown-linux-gnu',
});

export const PROGRAM_TARGET_TRIPLES = Object.freeze([
  ...Object.values(TRIPLE_BY_HOST),
  'x86_64-unknown-linux-musl',
  'aarch64-unknown-linux-musl',
]);

export function hostProgramTriple(platform = process.platform, arch = process.arch) {
  return TRIPLE_BY_HOST[`${platform} ${arch}`] ?? null;
}

/**
 * Whether a program built for `triple` starts on a machine whose own target is `hostTriple`: its own
 * target, or the static musl build of the same Linux architecture, which a glibc Linux runs too.
 */
export function programRunsOnHost(triple, hostTriple = hostProgramTriple()) {
  if (!hostTriple) return false;
  return triple === hostTriple || triple === hostTriple.replace(/-gnu$/, '-musl');
}

const executableSuffix = (triple) => (triple.includes('-windows-') ? '.exe' : '');

/**
 * The folder Cargo builds into when run from `root`: the one `CARGO_TARGET_DIR` (or its longer name
 * `CARGO_BUILD_TARGET_DIR`) names, read from `root` when relative, else `src-tauri/target`.
 */
function cargoTargetDir(root, env = process.env) {
  const named = env.CARGO_TARGET_DIR || env.CARGO_BUILD_TARGET_DIR;
  return named ? path.resolve(root, named) : path.join(root, 'src-tauri', 'target');
}

/** Cargo's output: `<target>/<profile>` for the host, `<target>/<triple>/<profile>` for another target. */
export function cargoProgramPath(root, triple, hostTriple = hostProgramTriple(), profile = 'release', env = process.env) {
  const folder = triple === hostTriple ? [profile] : [triple, profile];
  return path.join(cargoTargetDir(root, env), ...folder, `${CARGO_BINARY}${executableSuffix(triple)}`);
}

/** The file Tauri's `externalBin` looks for and the launcher starts. */
export function sidecarPath(root, triple) {
  return path.join(root, MCP_BINARY_OUTPUT_DIR, `${MCP_BINARY_NAME}-${triple}${executableSuffix(triple)}`);
}

/** The channel `rust-toolchain.toml` pins, such as `1.100.0`. */
export function pinnedToolchain(toolchainFile) {
  const channel = /^\s*channel\s*=\s*"([^"]+)"/m.exec(toolchainFile)?.[1];
  if (!channel) throw new Error('rust-toolchain.toml names no channel');
  return channel;
}

/** What `rustc --version` reports, such as `1.100.0`; null when the output is not a version line. */
export function reportedToolchain(rustcVersionOutput) {
  return /^rustc (\d+\.\d+\.\d+)/.exec(String(rustcVersionOutput).trim())?.[1] ?? null;
}

/** The line a build prints when the compiler is not the one Atlas is tested with; null when it is. */
export function toolchainNotice(pinned, found) {
  if (found === pinned) return null;
  return `Built with Rust ${found ?? '(unknown)'}. Atlas is tested with Rust ${pinned}; install it with rustup to build the tested program.`;
}

/** Spelled in `crates/mcp-server/src/main.rs` and `src-tauri/build.rs` too; a test compares them. */
export const UNSHIPPED_MARK = 'ontology-atlas-mcp:unshipped-build';

/** Why the program at `file` must not ship or be measured as the shipped one, or null. */
export function unshippedProblem(file) {
  const bytes = readFileSync(file);
  if (bytes.length === 0) return `${file} is an empty stand-in; run \`pnpm mcp:build-binary\``;
  if (bytes.includes(UNSHIPPED_MARK)) return `${file} is a local build without the shipping settings; run \`pnpm mcp:build-binary\``;
  return null;
}
