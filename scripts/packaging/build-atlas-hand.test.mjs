import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { appSigningCommands } from '../lib/macos-artifact/app-signing.mjs';
import { HAND_MARK } from '../lib/macos-artifact/hand-signing.mjs';
import { HAND_BUNDLE, appFacts, handInside, handProgram, infoPlist, placeHand, placedHand } from './build-atlas-hand.mjs';
import { appProgramProblem, appPrograms, askedForStandIn, handMarkProblem, shippedHandProblem, standInProblem } from './check-shipped-program.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const MAC = 'aarch64-apple-darwin';

/** A folder with what the helper's bundle is made from. */
function checkout(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-hand-build-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'src-tauri/icons'), { recursive: true });
  for (const file of ['src-tauri/tauri.conf.json', 'src-tauri/icons/icon.icns']) cpSync(path.join(ROOT, file), path.join(root, file));
  const program = path.join(root, 'program');
  writeFileSync(program, 'program');
  return { root, program };
}

test('the app takes the helper from where it is built, on macOS alone', () => {
  const { files } = JSON.parse(read('src-tauri/tauri.macos.conf.json')).bundle.macOS;
  assert.deepEqual(
    Object.entries(files).map(([inside, from]) => [path.join('/A.app/Contents', inside), path.join(ROOT, 'src-tauri', from)]),
    [[handInside('/A.app'), placedHand(ROOT)]],
  );
  for (const others of ['src-tauri/tauri.conf.json', 'src-tauri/tauri.linux.conf.json', 'src-tauri/tauri.dev.conf.json']) {
    assert.ok(!read(others).includes(HAND_BUNDLE), others);
  }
});

test('every command that packages the macOS app builds the helper first', () => {
  const packaging = Object.entries(JSON.parse(read('package.json')).scripts).filter(([, command]) => command.includes('tauri build --bundles app'));
  assert.ok(packaging.length >= 3, 'if no packaging command is found this guards nothing');
  for (const [name, command] of packaging) {
    const built = command.indexOf('pnpm hand:build ');
    assert.ok(built >= 0 && built < command.indexOf('tauri build'), name);
  }
});

test('the helper has the identifier Atlas looks for and no window or Dock icon', () => {
  assert.equal(appFacts(ROOT).identifier, 'dev.jinan.ontology-atlas.hand');
  const plist = infoPlist({ ...appFacts(ROOT), copyright: 'A & <B>' });
  assert.match(plist, /<key>LSUIElement<\/key>\s*<true\/>/);
  assert.match(plist, /A &amp; &lt;B&gt;/);
  const signedBy = read('src-tauri/crates/machine-calls/src/signed_by.rs');
  assert.ok(signedBy.includes(`None => "${JSON.parse(read('src-tauri/tauri.conf.json')).identifier}"`), 'the program compares with the app it ships in');
});

test('packaging refuses a helper that is missing, empty, of another app or of another version', (t) => {
  const { root, program } = checkout(t);
  assert.match(shippedHandProblem(root, MAC), /missing/);
  assert.equal(shippedHandProblem(root, 'x86_64-pc-windows-msvc'), null);
  assert.equal(shippedHandProblem(root, 'x86_64-unknown-linux-gnu'), null);
  placeHand(root, program);
  assert.equal(shippedHandProblem(root, MAC), null);
  assert.ok(!existsSync(`${placedHand(root)}.new`));

  placeHand(root, program, 'dev.jinan.ontology-atlas.walk');
  assert.match(shippedHandProblem(root, MAC), /is dev\.jinan\.ontology-atlas\.walk\.hand/);

  placeHand(root, program);
  const plist = path.join(placedHand(root), 'Contents/Info.plist');
  writeFileSync(plist, readFileSync(plist, 'utf8').replaceAll(appFacts(root).version, '0.0.1'));
  assert.match(shippedHandProblem(root, MAC), /is of 0\.0\.1/);

  placeHand(root, program);
  writeFileSync(handProgram(placedHand(root)), '');
  assert.match(shippedHandProblem(root, MAC), /has no program/);
});

test('packaging refuses an app that would start the stand-in', (t) => {
  assert.equal(askedForStandIn({}), null);
  assert.match(askedForStandIn({ ATLAS_HAND_STAND_IN: '/x' }), /unset it/);

  const { root } = checkout(t);
  const target = path.join(root, 'src-tauri/target');
  for (const folder of ['release', `${MAC}/release`]) mkdirSync(path.join(target, folder), { recursive: true });
  const app = path.join(target, 'release/ontology-atlas');
  writeFileSync(app, 'an app');
  assert.deepEqual(appPrograms(root, MAC, {}), [app]);
  assert.equal(standInProblem(app), null);
  writeFileSync(app, 'an app \0/a/scripts/walk/stand-in-hand.mjs\0');
  assert.match(standInProblem(app), /was built to start the stand-in/);

  const bundle = path.join(root, 'A.app/Contents');
  mkdirSync(path.join(bundle, 'Resources/deep'), { recursive: true });
  assert.equal(standInProblem(bundle), null);
  writeFileSync(path.join(bundle, 'Resources/deep/stand-in-hand.mjs'), '');
  assert.match(standInProblem(bundle), /never ships/);
});

test('packaging refuses an app whose mark of the hand is not what the build was asked for', (t) => {
  const { program } = checkout(t);
  assert.equal(handMarkProblem(program, MAC, {}), null);
  assert.match(handMarkProblem(program, MAC, { ATLAS_MAC_HAND: '1' }), /does not carry the mark/);
  assert.equal(handMarkProblem(program, 'x86_64-pc-windows-msvc', { ATLAS_MAC_HAND: '1' }), null);
  writeFileSync(program, `\0${HAND_MARK}\0`);
  assert.equal(handMarkProblem(program, MAC, { ATLAS_MAC_HAND: '1' }), null);
  for (const env of [{}, { ATLAS_MAC_HAND: '0' }]) assert.match(handMarkProblem(program, MAC, env), /built with the hand/);
});

test('packaging looks at the program of the build that is packaged, debug or release', (t) => {
  const { root } = checkout(t);
  const debug = { TAURI_ENV_DEBUG: 'true' };
  assert.match(appProgramProblem(root, MAC, {}), /there is no ontology-atlas/);
  assert.equal(appProgramProblem(root, MAC, { ...debug, ATLAS_MAC_HAND: '1' }), null);
  const place = (profile, text) => {
    const folder = path.join(root, 'src-tauri/target', profile);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'ontology-atlas'), text);
  };
  place('debug', HAND_MARK);
  assert.match(appProgramProblem(root, MAC, {}), /there is no ontology-atlas/);
  assert.match(appProgramProblem(root, MAC, debug), /built with the hand/);
  place('release', 'an app');
  assert.equal(appProgramProblem(root, MAC, {}), null);
  assert.equal(appProgramProblem(root, MAC, { ...debug, ATLAS_MAC_HAND: '1' }), null);
});

test('the inner programs are signed first, each with the hardened runtime and none with --deep', () => {
  for (const [identity, timestamp] of [['Developer ID', true], ['-', false]]) {
    const commands = appSigningCommands('/A.app', identity, { timestamp });
    assert.deepEqual(commands.map((command) => command.at(-1)), [handInside('/A.app'), '/A.app/Contents/MacOS/ontology-atlas-mcp', '/A.app']);
    for (const command of commands) {
      assert.ok(!command.includes('--deep'));
      assert.equal(command[command.indexOf('--options') + 1], 'runtime');
      assert.equal(command.includes('--timestamp'), timestamp);
    }
  }
});

test('signed so, the app holds a helper with an identity of its own', { skip: process.platform !== 'darwin' }, (t) => {
  const { root } = checkout(t);
  const app = path.join(root, 'Ontology Atlas.app');
  mkdirSync(path.join(app, 'Contents/MacOS'), { recursive: true });
  for (const program of ['ontology-atlas', 'ontology-atlas-mcp']) cpSync('/usr/bin/true', path.join(app, 'Contents/MacOS', program));
  const plist = infoPlist({ ...appFacts(ROOT), identifier: 'dev.jinan.ontology-atlas' });
  writeFileSync(path.join(app, 'Contents/Info.plist'), plist.replace('<string>atlas-hand</string>', '<string>ontology-atlas</string>'));
  cpSync(placeHand(root, '/usr/bin/true'), handInside(app), { recursive: true });
  const codesign = (...args) => {
    const done = spawnSync('codesign', args, { encoding: 'utf8' });
    assert.equal(done.status, 0, done.stderr);
    return done.stderr;
  };
  for (const command of appSigningCommands(app, '-', { timestamp: false })) codesign(...command);
  codesign('--verify', '--deep', '--strict', app);
  for (const [bundle, identifier] of [[handInside(app), 'dev.jinan.ontology-atlas.hand'], [app, 'dev.jinan.ontology-atlas']]) {
    const said = codesign('-dv', bundle);
    assert.match(said, new RegExp(`^Identifier=${identifier}$`, 'm'));
    assert.match(said, /flags=0x10002\(adhoc,runtime\)/);
  }
});
