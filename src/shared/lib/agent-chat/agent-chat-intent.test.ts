import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  consumeQueuedAgentChatIntent,
  queueAgentChatIntent,
  requestAgentChat,
  subscribeAgentChatIntent,
} from './agent-chat-intent';

describe('agent chat intent', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('delivers a same-screen request through the live window event', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAgentChatIntent(listener);

    requestAgentChat('claude-acp');

    expect(listener).toHaveBeenCalledWith('claude-acp', null, null, 'send');
    unsubscribe();
  });

  it('carries one runtime across a destination change and consumes it once', () => {
    queueAgentChatIntent('codex');

    expect(consumeQueuedAgentChatIntent()).toEqual({ runtimeId: 'codex', prompt: null, vaultRoot: null, mode: 'send' });
    expect(consumeQueuedAgentChatIntent()).toBeUndefined();
  });

  it('carries the opening turn a door asked for, live and across a destination change', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAgentChatIntent(listener);
    requestAgentChat('claude-acp', 'Build a first ontology for /repo.');
    expect(listener).toHaveBeenCalledWith('claude-acp', 'Build a first ontology for /repo.', null, 'send');
    unsubscribe();

    queueAgentChatIntent('codex', 'Build a first ontology for /repo.');
    expect(consumeQueuedAgentChatIntent()).toEqual({
      runtimeId: 'codex',
      prompt: 'Build a first ontology for /repo.',
      vaultRoot: null,
      mode: 'send',
    });
  });

  it('carries the folder a request is for, live and across a destination change', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAgentChatIntent(listener);
    requestAgentChat(null, 'Build a first map of /repo.', '/repo/atlas');
    expect(listener).toHaveBeenCalledWith(null, 'Build a first map of /repo.', '/repo/atlas', 'send');
    unsubscribe();

    queueAgentChatIntent(null, 'Build a first map of /repo.', '/repo/atlas');
    expect(consumeQueuedAgentChatIntent()?.vaultRoot).toBe('/repo/atlas');
  });

  it('a blank turn degrades to an ordinary open rather than sending nothing', () => {
    // The door's first promise is the conversation; the sentence is the convenience. A whitespace
    // prompt must not become an empty message the agent has to answer.
    const listener = vi.fn();
    const unsubscribe = subscribeAgentChatIntent(listener);
    requestAgentChat('claude-acp', '   ');
    expect(listener).toHaveBeenCalledWith('claude-acp', null, null, 'send');
    unsubscribe();

    queueAgentChatIntent('codex', '   ');
    expect(consumeQueuedAgentChatIntent()).toEqual({ runtimeId: 'codex', prompt: null, vaultRoot: null, mode: 'send' });
  });

  it('carries a draft request, live and across a destination change, and reads anything else as send', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAgentChatIntent(listener);
    requestAgentChat(null, 'Restore the hook script.', '/repo/atlas', 'draft');
    expect(listener).toHaveBeenCalledWith(null, 'Restore the hook script.', '/repo/atlas', 'draft');
    unsubscribe();

    queueAgentChatIntent(null, 'Restore the hook script.', '/repo/atlas', 'draft');
    expect(consumeQueuedAgentChatIntent()?.mode).toBe('draft');
    window.sessionStorage.setItem(
      'ontology-atlas:agent-chat-intent:pending',
      JSON.stringify({ runtimeId: null, prompt: 'Restore the hook script.', mode: 'later' }),
    );
    expect(consumeQueuedAgentChatIntent()?.mode).toBe('send');
  });

  it('drops malformed queued data instead of opening an invented runtime', () => {
    window.sessionStorage.setItem('ontology-atlas:agent-chat-intent:pending', '{broken');
    expect(consumeQueuedAgentChatIntent()).toBeUndefined();
  });
});
it('reports acceptance only when a live receiver explicitly accepts the request',()=>{
 expect(requestAgentChat(null,'Inspect existing records.')).toBe(false);
 const reject=subscribeAgentChatIntent(()=>false);expect(requestAgentChat(null,'Inspect existing records.')).toBe(false);reject();
 const accept=subscribeAgentChatIntent(()=>true);expect(requestAgentChat(null,'Inspect existing records.')).toBe(true);accept();
 expect(consumeQueuedAgentChatIntent()).toBeUndefined();
});
