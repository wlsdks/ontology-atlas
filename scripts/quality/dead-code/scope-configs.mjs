export const KNIP_VERSION = '6.57.0';

export const MANIFEST_ISSUES = ['dependencies', 'devDependencies', 'optionalPeerDependencies'];
export const RATCHET_TYPES = ['exports', 'types', 'nsExports', 'nsTypes', 'enumMembers', 'namespaceMembers', 'duplicates'];
export const RUNTIME_BLOCKERS = ['files', ...MANIFEST_ISSUES, 'unlisted', 'unresolved', 'binaries', 'catalog', 'cycles'];
export const VERIFICATION_BLOCKERS = ['files', 'unlisted', 'unresolved', 'binaries', 'catalog', 'cycles'];
const ALL_ISSUES = [...new Set([...RUNTIME_BLOCKERS, ...RATCHET_TYPES])];
const WITHOUT_MANIFEST = ALL_ISSUES.filter(type => !MANIFEST_ISSUES.includes(type));
const source = (entry, project, include = ALL_ISSUES, extras = {}) => ({ entry, project, include, ...extras });

// Scripts share the root manifest but cannot claim its UI dependencies as script deps, so the
// manifest belongs to frontend/runtime only.
export const SCOPE_CONFIGS = Object.freeze({
  frontend: Object.freeze({
    cwd: '.',
    // A generated contract joins the types of `call` by itself, so no file need import it.
    runtime: source(
      ['app/styles/*.css', 'vitest.config.ts', 'vitest.setup.ts', 'playwright.config.ts', 'src/app/old-folder-cleanup.ts', 'src/app/app-route-tree.gen.ts', 'scripts/web/site/*.{ts,tsx}'],
      ['app/**/*.css', 'src/**/*.{ts,tsx}', 'scripts/web/site/*.{ts,tsx}', 'scripts/vite/*.ts', '!**/*.{test,spec}.{ts,tsx}', '!**/*.fixture.ts', '!src/entities/docs-vault/data/**', '!src/features/*/contract.ts', '!src/shared/contract/*.ts'],
      ALL_ISSUES,
      // The Node.js plugin would make every `*.test.ts` and `test-*.ts` an entry, so an export only tests
      // call would count as used; product code here must be reached from a product entry.
      { node: false, vitest: false, playwright: false, ignoreExportsUsedInFile: true },
    ),
    // A `*.fixture.ts` beside its tests is test data: only tests may import it, so it is checked with them.
    verification: source(['src/**/*.{test,spec}.{ts,tsx}', 'tests/**/*.{test,spec}.{ts,tsx}', 'app/globals.css', 'app/styles/*.css'], ['src/**/*.{test,spec}.{ts,tsx}', 'src/**/*.fixture.ts', 'tests/**/*.{test,spec}.{ts,tsx}', 'app/**/*.css'], WITHOUT_MANIFEST),
  }),
  scripts: Object.freeze({
    cwd: '.',
    runtime: source(['app/globals.css', 'app/styles/*.css', '.githooks/*.mjs', 'scripts/lib/check-rules/*.mjs', 'scripts/lib/guards/judge-shell-call.mjs', 'scripts/lib/research/guard-tool-call.mjs', 'scripts/web/site/prerender-site.mjs', 'scripts/vite/*.ts'], ['.githooks/*.mjs', 'scripts/**/*.mjs', '!scripts/**/*.test.mjs', '!scripts/quality/dead-code/**', 'app/**/*.css'], WITHOUT_MANIFEST),
    verification: source(['scripts/**/*.test.mjs', 'app/globals.css', 'app/styles/*.css'], ['scripts/**/*.test.mjs', 'app/**/*.css'], WITHOUT_MANIFEST),
  }),
  mcp: Object.freeze({
    cwd: 'mcp',
    runtime: source([], ['src/**/*.{js,mjs}', 'scripts/**/*.mjs', '!**/*.test.mjs']),
    verification: source(['src/**/*.test.mjs', 'scripts/**/*.test.mjs'], ['src/**/*.test.mjs', 'scripts/**/*.test.mjs'], WITHOUT_MANIFEST),
  }),
});

export function scopesFor(scope) {
  if (scope === 'all') return Object.keys(SCOPE_CONFIGS);
  if (scope in SCOPE_CONFIGS) return [scope];
  throw new Error(`unknown --scope ${scope}; expected frontend, scripts, mcp, or all`);
}

export function parseArguments(argv) {
  const parsed = { scope: 'all', json: false, updateBaseline: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') parsed.json = true;
    else if (arg === '--update-baseline') parsed.updateBaseline = true;
    else if (arg === '--scope') parsed.scope = argv[++index] ?? '';
    else if (arg.startsWith('--scope=')) parsed.scope = arg.slice(8);
    else throw new Error(`unknown argument: ${arg}`);
  }
  scopesFor(parsed.scope);
  if (parsed.updateBaseline && parsed.scope !== 'all') throw new Error('--update-baseline requires --scope all');
  return parsed;
}
