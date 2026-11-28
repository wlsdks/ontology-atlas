/**
 * The name and path contract for the bundled MCP binary. The app carries the MCP
 * server inside its bundle so a user attaches an agent with no node, npx or source checkout; Tauri's
 * `externalBin` bakes a `<name>-<rust-target-triple>` file to `Contents/MacOS/<name>`, because Apple
 * flags an executable inside Resources during notarisation. The name contract is defined here only.
 */

export const MCP_BINARY_NAME = 'ontology-atlas-mcp';

/** Where compile output lands (gitignored — build output). */
export const MCP_BINARY_OUTPUT_DIR = 'src-tauri/binaries';

/** The Rust target triples the app ships the sidecar for. */
export const SUPPORTED_TARGET_TRIPLES = Object.freeze(['aarch64-apple-darwin', 'x86_64-apple-darwin', 'x86_64-pc-windows-msvc']);

/** node's platform and architecture → Rust target triple. */
export function hostTargetTriple(platform = process.platform, arch = process.arch) {
  if (platform === 'darwin' && arch === 'arm64') return 'aarch64-apple-darwin';
  if (platform === 'darwin' && arch === 'x64') return 'x86_64-apple-darwin';
  if (platform === 'win32' && arch === 'x64') return 'x86_64-pc-windows-msvc';
  return null;
}

/** The filename `externalBin` actually looks for. */
export function binaryFileNameForTriple(triple) {
  const extension = triple.includes('-windows-') ? '.exe' : '';
  return `${MCP_BINARY_NAME}-${triple}${extension}`;
}
