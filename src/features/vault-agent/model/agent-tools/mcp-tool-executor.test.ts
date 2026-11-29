import { describe, expect, it, vi } from 'vitest';

import { bridgeToolsFromSurface } from '@/tests/helpers/vault-agent-bridge-tools';

import { readToolJson } from './agent-tool';
import { createMcpToolExecutor, slugsInReply, type McpToolExecutorDeps } from './mcp-tool-executor';

function executor(overrides: Partial<McpToolExecutorDeps> = {}) {
  const call = vi.fn<McpToolExecutorDeps['call']>(async (name, args) => ({
    text: args.confirm === false ? `preview of ${name}` : JSON.stringify({ nodes: [{ slug: 'capabilities/pay' }] }),
    isError: false,
  }));
  const deps: McpToolExecutorDeps = { tools: bridgeToolsFromSurface(), call, appliesWithoutCard: () => true, mayPreview: () => true, mayRead: () => true, ...overrides };
  return { run: createMcpToolExecutor(deps), call: deps.call as typeof call };
}

describe('createMcpToolExecutor', () => {
  it('answers a tool the bridge does not list without asking it', async () => {
    const { run, call } = executor();
    const result = await run.execute({ id: '1', name: 'delete_concept', args: { slug: 'x', confirm: true }, argsInvalid: false });
    expect(result.outcome).toBe('unknown-tool');
    expect(call).not.toHaveBeenCalled();
  });

  it('answers arguments that are not an object without asking the bridge', async () => {
    const { run, call } = executor();
    const result = await run.execute({ id: '1', name: 'list_concepts', args: {}, argsInvalid: true });
    expect(result.outcome).toBe('args-invalid');
    expect(call).not.toHaveBeenCalled();
  });

  it('sends a read at once, whatever the write policy says, and wraps the reply as untrusted', async () => {
    const appliesWithoutCard = vi.fn(() => false);
    const { run, call } = executor({ appliesWithoutCard });
    const result = await run.execute({ id: '1', name: 'list_concepts', args: { limit: 3 }, argsInvalid: false });
    expect(call).toHaveBeenCalledWith('list_concepts', { limit: 3 });
    expect(appliesWithoutCard).not.toHaveBeenCalled();
    expect(result.content.startsWith('<untrusted_vault_content>')).toBe(true);
    expect(readToolJson(result.content)).toEqual({ nodes: [{ slug: 'capabilities/pay' }] });
    expect(result.readSlugs).toEqual(['capabilities/pay']);
    expect(run.waiting).toEqual([]);
  });

  it('refuses a read whose path leaves the opened folders without asking the bridge', async () => {
    const { run, call } = executor({ mayRead: () => false });
    const result = await run.execute({ id: '1', name: 'analyze_repo_structure', args: { rootPath: '/Users/someone' }, argsInvalid: false });
    expect(call).not.toHaveBeenCalled();
    expect(JSON.parse(result.content)).toEqual({ error: 'path_outside_opened_folders' });
  });

  it('sends a write the policy passes, between the undo hooks, and counts it', async () => {
    const order: string[] = [];
    const { run } = executor({
      beforeWrite: () => order.push('before'),
      call: async (name) => { order.push(`call:${name}`); return { text: '{}', isError: false }; },
      onWriteSent: (name) => order.push(`sent:${name}`),
    });
    await run.execute({ id: '1', name: 'patch_concept', args: { slug: 'x', body: 'y' }, argsInvalid: false });
    expect(order).toEqual(['before', 'call:patch_concept', 'sent:patch_concept']);
    expect(run.writesSent).toBe(1);
  });

  it('holds a write the policy refuses, with its arguments as the shown text, and tells the model nothing was written', async () => {
    const { run, call } = executor({ appliesWithoutCard: () => false });
    const args = { slug: 'x', body: '' };
    const result = await run.execute({ id: 't', name: 'patch_concept', args, argsInvalid: false });
    expect(call).not.toHaveBeenCalled();
    expect(result.outcome).toBe('blocked-write');
    expect(JSON.parse(result.content)).toMatchObject({ ok: false, waitingForPerson: true });
    expect(run.waiting).toEqual([{ id: 't-1', name: 'patch_concept', args, shown: JSON.stringify(args, null, 2), shownKind: 'arguments' }]);
    expect(run.writesSent).toBe(0);
  });

  it('holds a previewing write inside the opened folders with the server\'s own preview text and queues it confirmed', async () => {
    const { run, call } = executor({ appliesWithoutCard: () => false });
    const args = { projectSlug: 'projects/app', rootPath: '/vault' };
    await run.execute({ id: 't', name: 'connect_project_source', args, argsInvalid: false });
    expect(call).toHaveBeenCalledExactlyOnceWith('connect_project_source', { ...args, confirm: false });
    expect(run.waiting).toEqual([
      { id: 't-1', name: 'connect_project_source', args: { ...args, confirm: true }, shown: 'preview of connect_project_source', shownKind: 'preview' },
    ]);
  });

  it('queues nothing when the preview itself fails, and returns the server\'s error', async () => {
    const { run } = executor({
      appliesWithoutCard: () => false,
      call: async () => ({ text: 'project-not-found', isError: true }),
    });
    const result = await run.execute({ id: 't', name: 'connect_project_source', args: { projectSlug: 'nope' }, argsInvalid: false });
    expect(result.isError).toBe(true);
    expect(readToolJson(result.content)).toBeNull();
    expect(result.content).toContain('project-not-found');
    expect(run.waiting).toEqual([]);
  });

  it('sends a preview the model asked for like a read when it stays in the opened folders', async () => {
    const appliesWithoutCard = vi.fn(() => false);
    const { run, call } = executor({ appliesWithoutCard });
    await run.execute({ id: 't', name: 'connect_project_source', args: { projectSlug: 'projects/app', confirm: false }, argsInvalid: false });
    expect(call).toHaveBeenCalledOnce();
    expect(appliesWithoutCard).not.toHaveBeenCalled();
    expect(run.waiting).toEqual([]);
  });

  it('holds a preview the model asked for of a folder outside the opened ones, as its arguments, asking nothing', async () => {
    const { run, call } = executor({ mayPreview: () => false });
    const args = { projectSlug: 'projects/app', rootPath: '/Users/someone/elsewhere', confirm: false };
    const result = await run.execute({ id: 't', name: 'connect_project_source', args, argsInvalid: false });
    expect(call).not.toHaveBeenCalled();
    expect(result.outcome).toBe('blocked-write');
    expect(run.waiting).toEqual([{ id: 't-1', name: 'connect_project_source', args, shown: JSON.stringify(args, null, 2), shownKind: 'arguments' }]);
  });

  it('holds a binding of a folder outside the opened ones without previewing it first', async () => {
    const mayPreview = vi.fn(() => false);
    const { run, call } = executor({ appliesWithoutCard: () => false, mayPreview });
    const args = { projectSlug: 'projects/app', rootPath: '/Users/someone/elsewhere', confirm: true };
    await run.execute({ id: 't', name: 'connect_project_source', args, argsInvalid: false });
    expect(mayPreview).toHaveBeenCalledWith('connect_project_source', { ...args, confirm: false });
    expect(call).not.toHaveBeenCalled();
    expect(run.waiting).toEqual([{ id: 't-1', name: 'connect_project_source', args, shown: JSON.stringify(args, null, 2), shownKind: 'arguments' }]);
  });
});

describe('slugsInReply', () => {
  it('reads each slug the reply names once, and skips one the cut split', () => {
    expect(slugsInReply('{"concepts":[{"slug":"a/b"},{"slug":"a/b"},{"slug":"c\\"d"}]}')).toEqual(['a/b', 'c"d']);
    expect(slugsInReply('{"slug":"a/b\\')).toEqual([]);
  });
});
