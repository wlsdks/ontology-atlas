import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { areaCrates } from '../../../scripts/lib/area-crates.mjs';
import { repositoryFiles } from '../../helpers/repository-files';
import { beforeInlineTests } from '../../helpers/shipped-rust';

/**
 * The `ontology-atlas://` scheme has exactly one door: no uid addresses, no node addresses, no second
 * address vocabulary for vault meaning, and no URL that writes or executes anything. The one door only
 * opens the add-connector form with its fields filled in.
 */

const repoRoot = join(import.meta.dirname, '..', '..', '..');

/** The one address this product mints and the one the app answers. */
const THE_ONE_DOOR = 'ontology-atlas://mcp?install=';

function read(relativePath: string): string {
  const absolute = join(repoRoot, relativePath);
  // A missing file must fail loudly rather than pass by absence: this gate exists to notice an
  // addition, and "the file moved" would otherwise read as "nothing was added".
  expect(existsSync(absolute), `${relativePath} must exist for this gate to mean anything`).toBe(
    true,
  );
  return readFileSync(absolute, 'utf8');
}

/** Source without its test module — negative examples in tests are the point, not a violation. */
function shippedBody(relativePath: string): string {
  return beforeInlineTests(read(relativePath));
}

function sourceFiles(relativeDir: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const absolute = join(dir, entry);
      if (statSync(absolute).isDirectory()) {
        if (entry !== 'node_modules') walk(absolute);
      } else if (/\.(mjs|js|ts|tsx|rs)$/.test(entry)) {
        found.push(absolute);
      }
    }
  };
  walk(join(repoRoot, relativeDir));
  return found;
}

/**
 * Every `ontology-atlas://` occurrence in a body, as the token that follows the scheme. A bare
 * mention with no destination (prose naming the scheme) reads as an empty string.
 */
function mintedAddresses(body: string): string[] {
  return [...body.matchAll(/ontology-atlas:\/\/[^\s"'`)\]]*/g)].map((match) => match[0]);
}

describe('the ontology-atlas:// scheme has exactly one door', () => {
  it('registers one scheme, in the one place a reviewer can read it', () => {
    const config = JSON.parse(read('src-tauri/tauri.conf.json'));

    expect(
      config.plugins?.['deep-link']?.desktop?.schemes,
      'exactly one scheme, and it is ours',
    ).toEqual(['ontology-atlas']);
    // The macOS bundler also accepts raw `CFBundleURLTypes`. Registration stays in the plugin
    // block so there is one spelling to review; a gate that knows one spelling and permits the
    // other is a gate that can be walked around.
    expect(
      JSON.stringify(config.bundle ?? {}),
      'bundle config must not declare CFBundleURLTypes',
    ).not.toMatch(/CFBundleURLTypes/i);
    expect(read('src-tauri/Info.plist')).not.toMatch(/CFBundleURLTypes/i);
  });

  it('hands the payload on undecoded and never logs the arriving URL', () => {
    // The one destination and the one query key are behaviour, held by the tests in
    // `src-tauri/src/app_shell/deep_link.rs`; these two bans are about what the source calls.
    const door = shippedBody('src-tauri/src/app_shell/deep_link.rs');

    // **One level of decoding, no recursion** — the fourth CVE lesson in
    // `src/shared/lib/connectors/mcp-install-link.ts`. The doorman never opens the payload: it checks the
    // characters, caps the length, and hands it on. A decoder here would be a second place that
    // has to agree with the first about what a config means.
    expect(door, 'the doorman must not decode the payload').not.toMatch(
      /serde_json::|base64::|::decode\(|from_utf8/,
    );
    // The URL is never logged. A refused link may be an address somebody was tricked into
    // pressing and its payload is a server config; the reason is what a report needs.
    const handler = read('src-tauri/src/app_shell/mod.rs').split('fn answer_deep_link')[1]?.split('\n}\n')[0];
    expect(handler, 'answer_deep_link must exist in app_shell/mod.rs').toBeTruthy();
    expect(handler, 'the arriving URL must never reach the log').not.toMatch(
      /log::(warn|info|error|debug)!\([^)]*\{url\}/,
    );
  });

  it('reaches the page under the event and the command the page waits on', () => {
    const rust = read('src-tauri/src/app_shell/deep_link.rs');
    const page = read('src/shared/lib/navigation/tauri-install-link.ts');
    const event = /const INSTALL_LINK_EVENT: &str = "([^"]+)"/.exec(rust)?.[1];
    expect(event).toBeTruthy();
    expect(/const INSTALL_LINK_EVENT = '([^']+)'/.exec(page)?.[1]).toBe(event);
    expect(rust).toContain('fn take_install_link(');
    expect(page).toContain("'take_install_link'");
    expect(read('src-tauri/src/lib.rs')).toContain('app_shell::deep_link::take_install_link,');
  });

  it('mints no address but that one, anywhere it ships', () => {
    const cut = areaCrates(repoRoot).map((name) => `src-tauri/crates/${name}/src`);
    const crate = repositoryFiles(['src-tauri/src', ...cut]).filter((file) => /\.(mjs|js|ts|tsx|rs)$/.test(file));
    expect(crate.length, 'the crate scan found no sources').toBeGreaterThan(30);
    for (const path of [
      ...crate,
      'src/shared/lib/connectors/mcp-install-link.ts',
      'src/features/mcp-connectors/ui/ConnectorsPanel.tsx',
      'src/features/mcp-connectors/model/use-install-link-arrival.ts',
    ]) {
      const body = path === 'src-tauri/src/app_shell/deep_link.rs' ? shippedBody(path) : read(path);
      for (const address of mintedAddresses(body)) {
        expect(
          address === 'ontology-atlas://' || address.startsWith(THE_ONE_DOOR),
          `${path} mints ${address}, which is not ${THE_ONE_DOOR}`,
        ).toBe(true);
      }
    }
  });

  it('keeps the agent surfaces free of a second address vocabulary', () => {
    // `mcp/` and the Rust MCP server are what hand an address to an agent, so a uid or node link would land there
    // first; they mint no second address vocabulary.
    for (const file of [...sourceFiles('mcp/src'), ...sourceFiles('src-tauri/crates/mcp-server/src')]) {
      expect(
        readFileSync(file, 'utf8'),
        `${file.slice(repoRoot.length + 1)} must not mint an ontology-atlas:// address`,
      ).not.toMatch(/ontology-atlas:\/\//);
    }
  });
});
