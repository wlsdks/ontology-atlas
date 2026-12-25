import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CONSTRUCTION_ROUND_CAP } from './turn-view';

describe('the Build from code round cap', () => {
  it('is the cap the runner enforces', () => {
    const rounds = readFileSync(join(import.meta.dirname, '../../../../src-tauri/crates/vault-agent/src/llm/agent_turn/rounds.rs'), 'utf8');
    const runner = /const CONSTRUCTION_ROUND_CAP: u32 = (\d+);/.exec(rounds)?.[1];
    expect(Number(runner)).toBe(CONSTRUCTION_ROUND_CAP);
  });
});
