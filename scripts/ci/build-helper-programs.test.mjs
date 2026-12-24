import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { hostProgramTriple, sidecarPath } from '../packaging/rust-mcp-program.mjs';
import { builtMcpProgram, goldensProgram, helperBuilds, placeProgram, unknownFeatures } from './build-helper-programs.mjs';
import { inputsRefusal, recordInputs } from './program-inputs.mjs';

const PLAIN = 'the MCP program';
const PINNED = 'the MCP program that reads ATLAS_DIFF_CLOCK_MS';

let root;
/** Cargo's output for one build: the program and the list of what was read for it. */
function built(bytes, reads = 'src-tauri/crates/mcp-server/src/main.rs') {
  const program = builtMcpProgram(root);
  mkdirSync(path.dirname(program), { recursive: true });
  writeFileSync(program, bytes);
  writeFileSync(`${program.replace(/\.exe$/, '')}.d`, `${program}: ${path.join(root, reads).replaceAll(' ', '\\ ')}\n`);
}
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'helper programs-')));
  for (const [file, text] of [['src-tauri/Cargo.toml', '[workspace]\n'], ['src-tauri/Cargo.lock', 'version = 4\n'], ['src-tauri/crates/mcp-server/Cargo.toml', '[package]\nname = "mcp-server"\n'], ['src-tauri/crates/mcp-server/src/main.rs', 'fn main() {}'], ['scripts/packaging/rust-mcp-program.mjs', ''], ['scripts/lib/packaging/mcp-binary.mjs', '']]) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test('each kind of MCP program is placed under its own name, and a build of the other kind is refused', () => {
  built(PINNED);
  assert.throws(() => placeProgram(root, 'mcp'), /the mcp program was built with differential-inputs/);
  placeProgram(root, 'goldens');
  built(PLAIN);
  assert.throws(() => placeProgram(root, 'goldens'), /the goldens program was built without differential-inputs/);
  placeProgram(root, 'mcp');
  assert.equal(readFileSync(goldensProgram(root), 'utf8'), PINNED);
  assert.equal(readFileSync(sidecarPath(root, hostProgramTriple()), 'utf8'), PLAIN);
});

test('the two are recorded and refused together', () => {
  built(PINNED);
  placeProgram(root, 'goldens');
  built(PLAIN);
  placeProgram(root, 'mcp');
  recordInputs(root, 'mcp-server');
  assert.equal(inputsRefusal(root, 'mcp-server'), null);
  rmSync(goldensProgram(root));
  assert.match(inputsRefusal(root, 'mcp-server'), /ontology-atlas-mcp-goldens is missing/);
});

test("a file only the goldens' program is built from is an input too", () => {
  built(PINNED, 'templates/pinned.md');
  placeProgram(root, 'goldens');
  built(PLAIN);
  placeProgram(root, 'mcp');
  assert.throws(() => recordInputs(root, 'mcp-server'), /built from templates\/pinned\.md, which its cache key leaves out/);
  assert.match(inputsRefusal(root, 'mcp-server'), /does not say what it was built from/);
});

test('nothing is built when nothing is asked for', () => {
  assert.deepEqual(helperBuilds({}), []);
});

test('a library feature the MCP program gets from its neighbour is refused until someone has looked at it', () => {
  const alone = 'mcp-server v0.1.0 (/a b/mcp-server) []\nserde v1.0.230 [derive,std]\nserde_json v1.0.157 [std]\nserde_json v1.0.157 [std] (*)\n';
  const beside = 'site-data v0.1.0 (/a b/site-data) []\nfont v1.0.0 [default]\n';
  assert.deepEqual(unknownFeatures(alone, `${alone.replace('[derive,std]', '[derive,rc,std]')}${beside}`), []);
  assert.deepEqual(unknownFeatures(alone, `${alone.replaceAll('1.0.157 [std]', '1.0.157 [arbitrary_precision,std]')}${beside}`), ['serde_json/arbitrary_precision']);
});
