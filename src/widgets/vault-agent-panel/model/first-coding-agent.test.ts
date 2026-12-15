import { describe, expect, it } from 'vitest';

import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

import { firstCodingAgentOf } from './first-coding-agent';

const found = (id: string, state: AcpRuntimeStatus['state']) => ({ id, state }) as AcpRuntimeStatus;

describe('firstCodingAgentOf', () => {
  it('prefers Claude Code, then Codex, among the agents on this computer', () => {
    expect(firstCodingAgentOf([found('codex-acp', 'ready'), found('claude-acp', 'node-missing')])).toEqual({ name: 'Claude Code', found: true });
    expect(firstCodingAgentOf([found('claude-acp', 'cli-missing'), found('codex-acp', 'login-unknown')])).toEqual({ name: 'Codex', found: true });
  });

  it('names Claude Code when neither is installed, or before detection answers', () => {
    expect(firstCodingAgentOf([found('cursor', 'ready'), found('codex-acp', 'binary-missing')])).toEqual({ name: 'Claude Code', found: false });
    expect(firstCodingAgentOf(null)).toEqual({ name: 'Claude Code', found: false });
  });
});
