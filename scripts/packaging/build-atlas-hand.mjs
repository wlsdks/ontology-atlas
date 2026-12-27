#!/usr/bin/env node
/**
 * Builds the helper "Atlas Hand" and places its bundle where `src-tauri/tauri.macos.conf.json` takes it
 * from into `Contents/Helpers` of the app. It is a bundle of its own, with an identifier of its own,
 * because macOS then gives the permission to press other apps to it and not to Atlas.
 *
 *   node scripts/packaging/build-atlas-hand.mjs      # `pnpm hand:build`
 *
 * It is signed with the app (`scripts/desktop/sign-macos-app.mjs`), not here. Elsewhere than on macOS
 * there is nothing to build and nothing asks for it. `ATLAS_APP_IDENTIFIER` names the app of a trial
 * instead of the product; such a helper serves that app alone and is refused for packaging.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cargoTargetDir, hostProgramTriple } from './rust-mcp-program.mjs';

export const HAND_BUNDLE = 'Atlas Hand.app';
export const HAND_PROGRAM = 'atlas-hand';
/** The name of the program `pnpm walk` puts in the helper's place, which nothing that ships may hold. */
export const STAND_IN = 'stand-in-hand';

/** Where the bundle is placed, and where the app's bundle holds it. */
export const placedHand = (root) => path.join(root, 'src-tauri', 'binaries', HAND_BUNDLE);
export const handInside = (appPath) => path.join(appPath, 'Contents', 'Helpers', HAND_BUNDLE);
export const handProgram = (bundle) => path.join(bundle, 'Contents', 'MacOS', HAND_PROGRAM);

/** What `src-tauri/tauri.conf.json` says of the app, as far as the helper says the same. */
export function appFacts(root, trial) {
  const { identifier, version, bundle } = JSON.parse(readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  return { identifier: `${trial || identifier}.hand`, version, copyright: bundle.copyright, oldestSystem: bundle.macOS.minimumSystemVersion };
}

const escaped = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** `LSUIElement`: it has no window, no Dock icon and no menu bar. */
export function infoPlist({ identifier, version, copyright, oldestSystem }) {
  const texts = {
    CFBundleDevelopmentRegion: 'en',
    CFBundleDisplayName: 'Atlas Hand',
    CFBundleExecutable: HAND_PROGRAM,
    CFBundleIconFile: 'icon.icns',
    CFBundleIdentifier: identifier,
    CFBundleInfoDictionaryVersion: '6.0',
    CFBundleName: 'Atlas Hand',
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    LSMinimumSystemVersion: oldestSystem,
    NSHumanReadableCopyright: copyright,
  };
  const lines = Object.entries(texts).map(([key, text]) => `  <key>${key}</key>\n  <string>${escaped(text)}</string>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${lines.join('\n')}
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
`;
}

/** Writes the bundle beside its place and moves it there whole, so no build takes half of one. */
export function placeHand(root, program, trial) {
  const placed = placedHand(root);
  const staging = `${placed}.new`;
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(path.join(staging, 'Contents', 'MacOS'), { recursive: true });
  mkdirSync(path.join(staging, 'Contents', 'Resources'));
  writeFileSync(path.join(staging, 'Contents', 'Info.plist'), infoPlist(appFacts(root, trial)));
  copyFileSync(path.join(root, 'src-tauri', 'icons', 'icon.icns'), path.join(staging, 'Contents', 'Resources', 'icon.icns'));
  copyFileSync(program, handProgram(staging));
  chmodSync(handProgram(staging), 0o755);
  rmSync(placed, { recursive: true, force: true });
  renameSync(staging, placed);
  return placed;
}

function build(root) {
  const args = ['build', '--release', '--locked', '-p', HAND_PROGRAM, '--manifest-path', path.join(root, 'src-tauri', 'Cargo.toml')];
  console.log(`▸ cargo ${args.join(' ')}`);
  const built = spawnSync('cargo', args, { stdio: 'inherit', cwd: root });
  if (built.status !== 0) throw new Error(`cargo build failed with exit ${built.status}`);
  const program = path.join(cargoTargetDir(root), 'release', HAND_PROGRAM);
  if (!existsSync(program)) throw new Error(`cargo reported success but ${program} is missing`);
  return placeHand(root, program, process.env.ATLAS_APP_IDENTIFIER);
}

if (import.meta.main) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  try {
    if (hostProgramTriple()?.endsWith('-apple-darwin')) console.log(`✔ ${path.relative(root, build(root))}`);
    else console.log('ℹ Atlas Hand is built on macOS only.');
  } catch (error) {
    console.error(`✖ ${error.message}`);
    process.exit(1);
  }
}
