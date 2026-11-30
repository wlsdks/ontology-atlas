import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { suggestFocusedChecks } from '../../../scripts/lib/ci/focused-check-suggestions.mjs';
import { FULL_LANE_COMMANDS } from '../../../scripts/ci/classify-change.mjs';

const PACKAGE = JSON.parse(readFileSync('package.json', 'utf8')) as {
  scripts: Record<string, string>;
  devDependencies?: Record<string, string>;
};
const ANALYZER_CONFIG = readFileSync('scripts/quality/dead-code/scope-configs.mjs', 'utf8');
const ROOT_LOCK = readFileSync('pnpm-lock.yaml', 'utf8');
const ANALYZER_ADAPTER = 'scripts/quality/dead-code/check.mjs';
const COMMAND = 'pnpm knip';

describe('dead-code gate wiring', () => {
  it('keeps the package command pointed at the analyzer adapter', () => {
    expect(PACKAGE.scripts.knip).toBe(`node ${ANALYZER_ADAPTER}`);
  });

  it('recommends the analyzer for every owned JavaScript/TypeScript scope', () => {
    const paths = [
      'src/shared/lib/example.ts',
      'scripts/quality/dead-code/check.mjs',
      'mcp/scripts/example.mjs',
      'mcp/scripts/call-tool.mjs',
      'package.json',
      'package-lock.json',
      'pnpm-lock.yaml',
      'mcp/package.json',
      'tsconfig.json',
      'vitest.config.ts',
      'playwright.config.ts',
    ];

    for (const path of paths) {
      const commands = Array.from(
        suggestFocusedChecks([path]).commands,
        (row: { command: string }) => row.command,
      );
      expect(commands.filter((command) => command === COMMAND), `${path} must recommend ${COMMAND}`).toHaveLength(1);
    }
  });

  it('runs the analyzer once, in the unit lane', () => {
    expect(FULL_LANE_COMMANDS.gates).not.toContain(COMMAND);
    expect(FULL_LANE_COMMANDS.mcp).not.toContain(COMMAND);
    expect(FULL_LANE_COMMANDS.unit.filter((command: string) => command === COMMAND)).toHaveLength(1);
  });

  it('keeps the analyzer version sourced from the exact locked Knip release', () => {
    const match = ANALYZER_CONFIG.match(/export const KNIP_VERSION = '([^']+)'/);
    expect(match?.[1], 'scope config must declare the analyzer version').toBeTruthy();
    const version = match![1];

    expect(PACKAGE.devDependencies?.knip).toBe(version);
    expect(ROOT_LOCK).toContain(`knip@${version}:`);
  });
});
