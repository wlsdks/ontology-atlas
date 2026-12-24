import { describe, expect, it } from 'vitest';

import { agentChatDoor, keyBranchYieldsToRuntime, type AgentChatDoorInput } from './agent-chat-door';

/** All 16 combinations of the four inputs, so the invariant holds exhaustively. */
const ALL: AgentChatDoorInput[] = [];
for (const hasRuntime of [false, true]) {
  for (const runtimeOpen of [false, true]) {
    for (const keyOpen of [false, true]) {
      for (const hasAskIntent of [false, true]) {
        ALL.push({ hasRuntime, runtimeOpen, keyOpen, hasAskIntent });
      }
    }
  }
}

describe('one chat window: which branch owns it', () => {
  it('no input combination gives both branches the window', () => {
    // The two open states must never both be true.
    for (const input of ALL) {
      const door = agentChatDoor(input);
      expect(
        door.runtime && door.key,
        `both chat windows opened: ${JSON.stringify(input)}`,
      ).toBe(false);
    }
  });

  it('open means one of the two owns the window, so the chip does not lie', () => {
    for (const input of ALL) {
      const door = agentChatDoor(input);
      expect(door.open, JSON.stringify(input)).toBe(door.runtime || door.key);
    }
  });

  it('the coding agent owns the window when one exists', () => {
    const door = agentChatDoor({
      hasRuntime: true,
      runtimeOpen: true,
      keyOpen: true,
      hasAskIntent: false,
    });
    expect(door).toEqual({ runtime: true, key: false, open: true });
  });

  it('the key branch owns the window without a coding agent', () => {
    const door = agentChatDoor({
      hasRuntime: false,
      runtimeOpen: true,
      keyOpen: true,
      hasAskIntent: false,
    });
    expect(door).toEqual({ runtime: false, key: true, open: true });
  });

  it('an ask-about-this from a node goes to the same window', () => {
    expect(
      agentChatDoor({
        hasRuntime: true,
        runtimeOpen: false,
        keyOpen: false,
        hasAskIntent: true,
      }),
    ).toEqual({ runtime: true, key: false, open: true });
    expect(
      agentChatDoor({
        hasRuntime: false,
        runtimeOpen: false,
        keyOpen: false,
        hasAskIntent: true,
      }),
    ).toEqual({ runtime: false, key: true, open: true });
  });

  it('a key window opened before detection found the coding agent yields to it', () => {
    const openedBeforeDetection = { runtimeOpen: false, keyOpen: true, hasAskIntent: false };
    expect(keyBranchYieldsToRuntime({ ...openedBeforeDetection, hasRuntime: false })).toBe(false);
    expect(keyBranchYieldsToRuntime({ ...openedBeforeDetection, hasRuntime: true })).toBe(true);
  });

  it('nothing yields without a coding agent, while the coding agent owns the window, or with nothing open', () => {
    for (const input of ALL) {
      const door = agentChatDoor(input);
      if (!input.hasRuntime || door.runtime || !door.open) {
        expect(keyBranchYieldsToRuntime(input), JSON.stringify(input)).toBe(false);
      }
    }
  });

  it('nothing opens when nobody opened it', () => {
    expect(
      agentChatDoor({
        hasRuntime: true,
        runtimeOpen: false,
        keyOpen: false,
        hasAskIntent: false,
      }),
    ).toEqual({ runtime: false, key: false, open: false });
  });
});
