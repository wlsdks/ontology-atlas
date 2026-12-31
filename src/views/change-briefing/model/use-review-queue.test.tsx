import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CitedCode } from '@/shared/contract/document-recheck';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { RecheckRow } from './recheck';
import type { RecheckTriage, TierName } from './recheck-triage';
import { NO_READINGS, type CitedByDocument } from './review-queue';
import type { RecheckBoard } from './use-recheck-board';
import { useReviewQueue } from './use-review-queue';

const cited = vi.hoisted(() => ({ counts: null as unknown }));
vi.mock('./use-cited-code', () => ({ useCitedCounts: () => cited.counts }));
vi.mock('@/entities/vault-session', () => ({ useVaultSessionIdentityScope: () => 'folder' }));

const row = (name: string, more: Partial<RecheckRow> = {}): RecheckRow => ({ reason: 'stale', nodeId: name, docSlug: name, name, path: `src/${name}.ts`, ...more });
const tier = (name: TierName, rows: RecheckRow[]) => ({ tier: name, count: rows.length, groups: [{ key: name, kind: 'other' as const, rows }] });
const boardOf = (first: RecheckRow[], tidy: RecheckRow[] = []) =>
  ({ triage: { first: tier('first', first), tidy: tier('tidy', tidy), changes: new Map(), total: first.length + tidy.length } satisfies RecheckTriage }) as unknown as RecheckBoard;

/** `share` of a document's ten cited lines changed; `null` cites none. */
const counted = (shares: Record<string, number | null>): CitedByDocument => new Map(Object.entries(shares).map(([name, share]) => [`${name}.md`, {
  document: `${name}.md`, says: null, comparedAt: null,
  places: share === null ? [] : [{ path: 'src/a.ts', start: 1, end: 10, pathNow: 'src/a.ts', changed: share * 10, added: 0, patch: null, removedBy: null, refused: false }],
} satisfies CitedCode]));
const UNCOUNTED = { cited: new Map(), isRead: false };
const COUNTED = { cited: counted({ alone: null, bare: null, close: 0, far: 0.4 }), isRead: true };
const ROWS = [row('alone'), row('bare'), row('far'), row('close')];

interface Step { board: RecheckBoard; isListRead: boolean }
const open = (first: Step) => renderHook(({ board, isListRead }: Step) => useReviewQueue(board, isListRead, NO_READINGS), { initialProps: first });
const shown = ({ current }: { current: ReturnType<typeof useReviewQueue> }) => (current.isReady ? `${current.heap?.name} ${current.at + 1}: ${current.question?.key}` : 'reading');

beforeEach(() => {
  clearArrivalMemory();
  cited.counts = UNCOUNTED;
});

describe('the question a visit opens on', () => {
  it('is the first of the first group, though the list came before what sorts it', () => {
    const { result, rerender } = open({ board: boardOf(ROWS), isListRead: false });
    expect(shown(result)).toBe('reading');
    cited.counts = COUNTED;
    rerender({ board: boardOf(ROWS), isListRead: false });
    expect(shown(result), 'what changed behind the rows is still read').toBe('reading');
    rerender({ board: boardOf(ROWS), isListRead: true });
    expect(shown(result)).toBe('small 1: close');
  });

  it('is what the last check found new, though the check was read last', () => {
    cited.counts = COUNTED;
    const { result, rerender } = open({ board: boardOf(ROWS), isListRead: false });
    rerender({ board: boardOf(ROWS.map((each) => (each.name === 'bare' ? { ...each, isNew: true } : each))), isListRead: true });
    expect(shown(result)).toBe('other 3: bare');
  });

  it('stays under the person when the list is read again and sorted anew', () => {
    cited.counts = COUNTED;
    const { result, rerender } = open({ board: boardOf(ROWS), isListRead: true });
    expect(shown(result)).toBe('small 1: close');
    rerender({ board: boardOf([row('early'), ...ROWS]), isListRead: false });
    expect(result.current.question?.key).toBe('close');
    expect(result.current.isReady, 'a question on screen is not taken away while Git is read').toBe(true);
    cited.counts = { cited: counted({ early: 0, alone: null, bare: null, close: 0.2, far: 0.1 }), isRead: true };
    rerender({ board: boardOf([row('early'), ...ROWS]), isListRead: true });
    expect(shown(result)).toBe('small 3: close');
  });

  it('is the one chosen on the last visit at once, before the rest is read', () => {
    cited.counts = COUNTED;
    const first = open({ board: boardOf(ROWS), isListRead: true });
    act(() => first.result.current.choose(first.result.current.beside(1)!.key));
    expect(shown(first.result)).toBe('small 2: far');
    first.unmount();
    expect(shown(open({ board: boardOf(ROWS), isListRead: false }).result)).toBe('small 2: far');
  });
});
