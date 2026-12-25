import { describe, expect, it } from 'vitest';

import { PRODUCT_DISCIPLINE } from '@/features/vault-agent/model/system-prompt';
import { NEXT_STEP_MAX_CHARS } from '@/shared/lib/llm-connection/agent-turn-protocol';

/**
 * The app's runner (`src-tauri/crates/vault-agent/src/llm/agent_turn/next_step.rs`) lifts the `NEXT:` line onto a chip,
 * so only the `PRODUCT_DISCIPLINE` instruction shapes it. The cap it quotes is the runner's own, and
 * the example must fit the chip whole; no sentence is pinned.
 */

/** The paragraph that governs the chip. Isolated so a failure names the right thing. */
const INSTRUCTION = PRODUCT_DISCIPLINE.split('\n').find((line) =>
  line.includes('starts with `NEXT:`'),
);

describe('NEXT: instruction requires one sentence a person can send as it is', () => {
  it('the check does not spin idle, since it actually found that paragraph in the prompt', () => {
    expect(PRODUCT_DISCIPLINE.length).toBeGreaterThan(2_000);
    expect(INSTRUCTION, 'PRODUCT_DISCIPLINE has no NEXT: paragraph').toBeDefined();
  });

  it('reads the length cap from code, so two places cannot drift apart', () => {
    expect(INSTRUCTION).toContain(`${NEXT_STEP_MAX_CHARS} characters or fewer`);
  });

  /**
   * The example is the only part a model copies literally, so it must reach the chip unshortened and
   * obey every rule the same paragraph states.
   */
  it('the example inside the instruction passes its own rule', () => {
    const nextStep = /`NEXT: ([^`]+)`/.exec(INSTRUCTION ?? '')?.[1];
    expect(nextStep, 'the instruction has no NEXT: example').toBeDefined();
    expect(nextStep!.length).toBeLessThanOrEqual(NEXT_STEP_MAX_CHARS);
    expect(nextStep).not.toContain('[[');
    // One sentence: exactly one terminator, and it ends the line.
    expect(nextStep!.replace(/[.?!]$/, '')).not.toMatch(/[.?!]/);
  });
});
