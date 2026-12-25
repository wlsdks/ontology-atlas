import { describe, expect, it } from 'vitest';

import type { HeartbeatRead } from '@/shared/contract/vault';
import { recordAnswer } from '../../../../scripts/design/look/source-text-program.mjs';

import { agentActivityStatusOf, freshHeartbeat, isAgentTurnRunning } from './agent-activity-status';

const UPDATED_AT = Date.parse('2026-06-06T05:00:00.000Z');

/** The status of a heartbeat file of this text, read by the app's Rust code `afterMs` after it was written. */
async function statusOf(heartbeat: object, afterMs = 60_000, appStartedMs = 0) {
  const told = (await recordAnswer('vault_agent_heartbeat', JSON.stringify({ agent: 'codex', updatedAt: new Date(UPDATED_AT).toISOString(), ...heartbeat }))) as HeartbeatRead;
  return agentActivityStatusOf(told, UPDATED_AT + afterMs, appStartedMs);
}

describe('what the heartbeat of a folder says', () => {
  it('says an agent is at work for five minutes, and nothing of now after them', async () => {
    expect(freshHeartbeat(await statusOf({ state: 'editing' }, 5 * 60_000))).toMatchObject({ agent: 'codex', state: 'editing' });
    const late = await statusOf({ state: 'editing' }, 5 * 60_000 + 1);
    expect(late).toMatchObject({ kind: 'written', stale: true });
    expect(freshHeartbeat(late)).toBeNull();
    expect(isAgentTurnRunning(late)).toBe(false);
  });

  it('says nothing of a turn of the app that closed in the middle of it, and still does of an agent outside', async () => {
    const appStartedAgain = UPDATED_AT + 30_000;
    expect(freshHeartbeat(await statusOf({ state: 'planning', byAtlas: true }, 60_000, appStartedAgain))).toBeNull();
    expect(freshHeartbeat(await statusOf({ state: 'planning' }, 60_000, appStartedAgain))).not.toBeNull();
    expect(freshHeartbeat(await statusOf({ state: 'planning', byAtlas: true }, 60_000, UPDATED_AT - 1))).not.toBeNull();
  });

  it('counts a turn as running until its heartbeat says complete', async () => {
    expect(isAgentTurnRunning(await statusOf({ state: 'verifying' }))).toBe(true);
    expect(isAgentTurnRunning(await statusOf({ state: 'complete' }))).toBe(false);
  });

  it('tells a newer file from a damaged one, and takes neither for an agent at work', async () => {
    for (const [heartbeat, kind] of [[{ v: 2 }, 'newer'], [{ state: 'thinking' }, 'damaged']] as const) {
      const status = await statusOf(heartbeat);
      expect(status).toEqual({ kind });
      expect(freshHeartbeat(status)).toBeNull();
    }
  });
});
