import { describe, expect, it } from 'vitest';

import { suggestFocusedChecks } from '../../../scripts/lib/ci/focused-check-suggestions.mjs';
import { FULL_LANE_COMMANDS } from '../../../scripts/ci/classify-change.mjs';

const COMMAND = 'pnpm knip';

describe('dead-code gate wiring', () => {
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
});
