import { describe, expect, it } from 'vitest';

import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

import { firstCodingAgentOf } from './first-coding-agent';

const found = (id: string, state: AcpRuntimeStatus['state']) => ({ id, state }) as AcpRuntimeStatus;

describe('firstCodingAgentOf', () => {
  it('prefers Claude Code, then Codex, among the agents on this computer', () => {
    expect(firstCodingAgentOf([found('codex-acp', 'ready'), found('claude-acp', 'node-missing')])).toBe('Claude Code');
    expect(firstCodingAgentOf([found('claude-acp', 'cli-missing'), found('codex-acp', 'login-unknown')])).toBe('Codex');
  });

  it('names Claude Code when neither is installed, or before detection answers', () => {
    expect(firstCodingAgentOf([found('cursor', 'ready'), found('codex-acp', 'binary-missing')])).toBe('Claude Code');
    expect(firstCodingAgentOf(null)).toBe('Claude Code');
  });
});
