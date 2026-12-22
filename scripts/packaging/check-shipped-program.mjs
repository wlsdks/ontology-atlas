#!/usr/bin/env node
/**
 * Tauri's `beforeBundleCommand`: stops the packaging of the app while the MCP program it is about to
 * copy is missing or the empty stand-in `src-tauri/build.rs` places for tests and lint. Tauri copies
 * the file at this moment, so it is looked at now and not when the app compiled.
 */
import { statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { hostProgramTriple, sidecarPath } from './rust-mcp-program.mjs';

/** Why the program for `triple` cannot be packaged, or null. */
export function shippedProgramProblem(root, triple) {
  const program = sidecarPath(root, triple);
  if (statSync(program, { throwIfNoEntry: false })?.size) return null;
  return `${path.relative(root, program)} is missing or an empty stand-in; run \`pnpm mcp:build-binary\` first`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const problem = shippedProgramProblem(root, process.env.TAURI_ENV_TARGET_TRIPLE || hostProgramTriple());
  if (problem) {
    console.error(`✖ ${problem}`);
    process.exit(1);
  }
}
