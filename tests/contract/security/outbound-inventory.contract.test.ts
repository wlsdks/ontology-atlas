import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { areaCrates } from '../../../scripts/lib/area-crates.mjs';
import { webContentSecurityPolicy } from '@/shared/config/site/web-content-security-policy';
import { repositoryFiles } from '../../helpers/repository-files';
import { beforeInlineTests } from '../../helpers/shipped-rust';
import { OUTBOUND_DESTINATION_PLACEHOLDERS, OUTBOUND_PATHS } from '@/widgets/app-settings-menu/model/outbound-paths';

/** A host the code names that no outbound row lists, each with its reason. */
const OUTBOUND_HOST_EXCEPTIONS: readonly { host: string; reason: string }[] = [
  { host: 'code.claude.com', reason: 'the documentation a row of Harness names; a person opens it in their browser, and Atlas asks it nothing' },
];

const ROOT = process.cwd();
/** The app's sources and those of each crate cut from it. */
const RUST_ROOTS = ['src-tauri/src', ...areaCrates(ROOT).map((name) => `src-tauri/crates/${name}/src`)];
const HOST_PATTERN = /https:\/\/([a-z0-9.-]+)/gi;
const LOCAL_SOURCES = new Set(["'self'", "'none'", 'ipc:', 'http://ipc.localhost', 'blob:', 'data:']);

function rustFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return rustFiles(path);
    return entry.name.endsWith('.rs') ? [path] : [];
  });
}

function isTestModuleFile(path: string, rustRoot: string): boolean {
  let name = relative(rustRoot, path).replaceAll('\\', '/').replace(/\.rs$/, '').replace(/\/mod$/, '');
  while (name !== '') {
    const parent = name.slice(0, Math.max(name.lastIndexOf('/'), 0));
    const leaf = name.slice(name.lastIndexOf('/') + 1);
    const owners = parent === '' ? ['lib.rs'] : [`${parent}.rs`, `${parent}/mod.rs`];
    const owner = owners.map((file) => join(rustRoot, file)).find(existsSync);
    if (owner && new RegExp(`#\\[cfg\\(test\\)\\]\\s*(?:pub(?:\\([a-z]+\\))?\\s+)?mod\\s+${leaf}\\s*[;{]`).test(readFileSync(owner, 'utf8'))) {
      return true;
    }
    name = parent;
  }
  return false;
}

/** Each Rust file the app is built from, by the folder its modules start at. */
const appRustFiles = () =>
  RUST_ROOTS.flatMap((root) =>
    repositoryFiles([root]).filter((file) => file.endsWith('.rs')).map((file) => [join(ROOT, root), join(ROOT, file)] as const),
  );

function productionRustHosts(files = appRustFiles()): Map<string, string[]> {
  const hosts = new Map<string, string[]>();
  for (const [rustRoot, file] of files) {
    if (isTestModuleFile(file, rustRoot)) continue;
    const source = readFileSync(file, 'utf8');
    const production = beforeInlineTests(source);
    for (const match of production.matchAll(HOST_PATTERN)) {
      const host = match[1]!.toLowerCase();
      hosts.set(host, [...(hosts.get(host) ?? []), relative(ROOT, file)]);
    }
  }
  return hosts;
}

function updaterHosts(): string[] {
  const config = JSON.parse(readFileSync(join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')) as {
    plugins?: { updater?: { endpoints?: string[] } };
  };
  const endpoints = (config.plugins?.updater?.endpoints ?? []).map((endpoint) => new URL(endpoint).hostname);
  const manifest = readFileSync(join(ROOT, 'scripts/desktop-release/build-updater-manifest.mjs'), 'utf8');
  const archives = [...manifest.matchAll(HOST_PATTERN)].map((match) => match[1]!.toLowerCase());
  expect(archives.length, 'the updater manifest names no archive host').toBeGreaterThan(0);
  return [...new Set([...endpoints, ...archives])];
}

/** The built-in model's download hosts, declared as one list in download.rs and checked on every redirect. */
function modelDownloadHosts(): string[] {
  const source = readFileSync(join(ROOT, 'src-tauri/crates/model-calls/src/embed/builtin/download.rs'), 'utf8');
  const declaration = /\bMODEL_DOWNLOAD_HOSTS\s*:\s*(?:&\s*)?\[[^\]]*\]\s*=\s*&?\s*\[([^\]]*)\]/u.exec(source);
  return declaration ? [...declaration[1]!.matchAll(/"([^"]+)"/gu)].map((match) => match[1]!) : [];
}

function scannedHosts(): Set<string> {
  return new Set([...productionRustHosts().keys(), ...updaterHosts(), ...modelDownloadHosts()]);
}

const placeholders = new Set<string>(OUTBOUND_DESTINATION_PLACEHOLDERS);
const rowHosts = new Set(OUTBOUND_PATHS.flatMap((row) => row.hosts).filter((host) => !placeholders.has(host)));
const exceptedHosts = new Set(OUTBOUND_HOST_EXCEPTIONS.map((exception) => exception.host));

function remoteSources(policy: Map<string, string[]>, directive: string): string[] {
  const sources = policy.get(directive) ?? policy.get('default-src') ?? [];
  return sources.filter((source) => !LOCAL_SOURCES.has(source));
}

function parseCsp(entries: [string, string][]): Map<string, string[]> {
  return new Map(entries.map(([name, value]) => [name, value.trim().split(/\s+/)]));
}

describe('outbound inventory', () => {
  it('excludes nested test modules while retaining production and unresolved owners', () => {
    const root = mkdtempSync(join(tmpdir(), 'atlas-outbound-modules-'));
    try {
      const files = {
        'engine.rs': '#[cfg(test)] mod tests { mod cancellation; }\nmod network;',
        'engine/tests/cancellation.rs': 'const URL: &str = "https://inline-test.invalid";',
        'engine/network.rs': 'const URL: &str = "https://production.invalid";',
        'legacy/mod.rs': '#[cfg(test)] mod tests;\nconst URL: &str = "https://below-a-test-item.invalid";',
        'legacy/tests.rs': 'const URL: &str = "https://file-test.invalid";',
        'unresolved/worker.rs': 'const URL: &str = "https://unresolved.invalid";',
        'lib.rs': '#[cfg(test)]\nmod checks;\nmod named;',
        'checks.rs': 'const URL: &str = "https://root-test.invalid";',
        'named.rs': 'mod tests;',
        'named/tests.rs': 'const URL: &str = "https://named-production.invalid";',
      };
      for (const [file, contents] of Object.entries(files)) {
        const path = join(root, file);
        mkdirSync(join(path, '..'), { recursive: true });
        writeFileSync(path, contents);
      }
      expect([...productionRustHosts(rustFiles(root).map((file) => [root, file] as const)).keys()].sort()).toEqual([
        'below-a-test-item.invalid', 'named-production.invalid', 'production.invalid', 'unresolved.invalid',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('lists every production https host and updater endpoint, or names why not', () => {
    const missing = [...productionRustHosts()]
      .filter(([host]) => !rowHosts.has(host) && !exceptedHosts.has(host))
      .map(([host, files]) => `${host} (${[...new Set(files)].join(', ')})`);
    const missingUpdater = updaterHosts().filter((host) => !rowHosts.has(host) && !exceptedHosts.has(host));
    expect([...missing, ...missingUpdater], '[R-OBS-5] nothing leaves this computer unlisted: add the host to outbound-paths.ts, or keep the data here').toEqual([]);
  });

  it('names no host that the scan cannot see', () => {
    const scanned = scannedHosts();
    expect([...rowHosts].filter((host) => !scanned.has(host))).toEqual([]);
    expect([...exceptedHosts].filter((host) => !scanned.has(host))).toEqual([]);
  });

  it('gives every exception a reason and keeps ids unique', () => {
    for (const exception of OUTBOUND_HOST_EXCEPTIONS) expect(exception.reason.trim()).not.toBe('');
    const ids = OUTBOUND_PATHS.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('lists package downloads whenever an agent adapter launches through npx or uvx', () => {
    const registry = JSON.parse(readFileSync(join(ROOT, 'src-tauri/crates/agent-hosting/src/acp-registry.json'), 'utf8')) as {
      agents?: { launch?: { kind?: string } }[];
    };
    const kinds = new Set((registry.agents ?? []).map((agent) => agent.launch?.kind));
    expect(kinds.size).toBeGreaterThan(0);
    const adapter = OUTBOUND_PATHS.find((row) => row.id === 'adapter-packages');
    if (kinds.has('npx') || kinds.has('uvx')) expect(adapter).toBeDefined();
    if (kinds.has('npx')) expect(adapter?.hosts).toContain('npm-registry');
    if (kinds.has('uvx')) expect(adapter?.hosts).toContain('python-package-index');
  });

  it('lets no screen fetch or load an image from a remote origin', () => {
    const tauri = JSON.parse(readFileSync(join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8')) as {
      app: { security: { csp: Record<string, string> } };
    };
    const web = parseCsp(
      webContentSecurityPolicy([]).split(';').map((part) => {
        const [name, ...sources] = part.trim().split(/\s+/);
        return [name!, sources.join(' ')] as [string, string];
      }),
    );
    const desktop = parseCsp(Object.entries(tauri.app.security.csp));
    for (const policy of [web, desktop]) {
      expect(remoteSources(policy, 'connect-src')).toEqual([]);
      expect(remoteSources(policy, 'img-src')).toEqual([]);
    }
  });
});
