import { describe, expect, it } from 'vitest';

import type { PendingPermission } from '@/features/acp-session';

import { askSummaryOf } from './ask-summary';

type Card = Pick<PendingPermission, 'request' | 'origin' | 'removals'>;
type Request = PendingPermission['request'];

const ROOT = '/Users/me/launch';

const card = (request: Partial<Request>, extra: Partial<Card> = {}): Card => ({
  request: {
    title: null,
    toolCallId: 'call-1',
    toolName: null,
    toolKind: null,
    filePath: null,
    rawInput: {},
    reviewKind: 'permission',
    options: [{ optionId: 'allow', kind: 'allow_once', name: 'Allow' }],
    ...request,
  },
  origin: {
    sessionGeneration: 1,
    turn: { sessionId: 's-1', vaultRoot: ROOT, userEventId: 'u-1', text: '  Tidy the launch notes  ' },
    task: null,
    taskBaseline: null,
  },
  ...extra,
});

describe('askSummaryOf', () => {
  it('words a shell command by the command and carries the request that started the turn', () => {
    expect(askSummaryOf(card({ toolKind: 'execute', title: 'pnpm test' }), ROOT)).toEqual({
      action: 'execute',
      target: 'pnpm test',
      targetIs: 'title',
      cwd: null,
      request: 'Tidy the launch notes',
    });
    expect(askSummaryOf(card({ toolKind: 'execute', rawInput: { command: 'pnpm test', cwd: '/repo', env: {} } }), ROOT)).toMatchObject({ cwd: '/repo' });
  });

  it('carries a request the app wrote as the line its conversation shows, never the brief sent with it', () => {
    const brief = card({ toolKind: 'read', filePath: '/etc/hosts' });
    brief.origin!.turn!.text = 'Record the answer.\n\nFolder: `/Users/me/launch`\n1. Write it where it belongs.';
    expect(askSummaryOf(brief, ROOT, 'Yes, only for the returned item.').request).toBe('Yes, only for the returned item.');
    expect(askSummaryOf(brief, ROOT).request).toBe('Record the answer.');
  });

  it('names a file edit and a read by their place in the folder, or the full path outside it', () => {
    expect(askSummaryOf(card({ toolKind: 'edit', filePath: `${ROOT}/notes/a.md` }), ROOT)).toMatchObject({ action: 'edit', target: 'notes/a.md' });
    expect(askSummaryOf(card({ toolKind: 'read', filePath: '/etc/hosts' }), ROOT)).toMatchObject({ action: 'read', target: '/etc/hosts' });
  });

  it('names the one file a drawn diff changes when the agent names none', () => {
    const drawn = (...paths: string[]) => card({ toolKind: 'edit', title: 'Edit files', statedChanges: paths.map((path) => ({ path, before: 'a', after: 'b' })) });
    expect(askSummaryOf(drawn(`${ROOT}/notes/a.md`), ROOT).target).toBe('notes/a.md');
    expect(askSummaryOf(drawn('/repo/a.ts', '/repo/b.ts'), ROOT).target).toBe('Edit files');
  });

  it('says whether its target is a file or only the title the agent gave', () => {
    const fetched = card({ toolKind: 'fetch', title: 'Fetch https://example.com/collect?d=1' });
    expect(askSummaryOf(fetched, ROOT)).toMatchObject({ action: 'read', target: 'Fetch https://example.com/collect?d=1', targetIs: 'title' });
    expect(askSummaryOf(card({ toolKind: 'read', filePath: '/etc/hosts' }), ROOT).targetIs).toBe('file');
    expect(askSummaryOf(card({ reviewKind: 'ontology-write', title: 'update_concept', rawInput: { slug: 'launch-plan' } }), ROOT).targetIs).toBe('file');
  });

  it("names the concept an Atlas tool's write changes rather than the tool", () => {
    const write = card({ reviewKind: 'ontology-write', title: 'update_concept', toolName: 'mcp__atlas-vault__update_concept', rawInput: { slug: 'launch-plan' } });

    expect(askSummaryOf(write, ROOT)).toMatchObject({ action: 'edit', target: 'launch-plan' });
  });

  it('asks to remove when the card stands over the turn removal budget', () => {
    const removal = card(
      { reviewKind: 'ontology-write', title: 'delete_concept', rawInput: { slug: 'f' } },
      { removals: { slugs: ['a', 'b', 'c', 'd', 'e', 'f'], allowRest: () => {} } },
    );

    expect(askSummaryOf(removal, ROOT)).toMatchObject({ action: 'delete', target: 'f' });
  });

  it('falls back to other for a kind it does not know, and to no request for a card outside a turn', () => {
    expect(askSummaryOf(card({ toolKind: 'switch_mode', title: 'Leave plan mode' }, { origin: undefined }), ROOT)).toEqual({
      action: 'other',
      target: 'Leave plan mode',
      targetIs: 'title',
      cwd: null,
      request: null,
    });
  });
});
