import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import koMessages from '../../../../messages/ko.json';
import { LibraryCollectionsConflictError, type LibraryCollectionItem } from '@/entities/library-collection';
import type { ConstellationCandidate, SavedConstellation } from '@/features/saved-constellations';
import { answerAskedClose, askedClose, endingLosesWords } from '@/shared/lib/navigation/unsaved-text';
import { SavedConstellationsControl } from './SavedConstellationsControl';

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  reload: vi.fn(),
  remove: vi.fn(),
  constellations: [] as SavedConstellation[],
}));

vi.mock('@/features/saved-constellations', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/features/saved-constellations')>();
  return {
    ...original,
    useSavedConstellations: () => ({
      status: 'ready' as const,
      constellations: mocks.constellations,
      error: null,
      reload: mocks.reload,
      saveConstellation: mocks.save,
      deleteConstellation: mocks.remove,
    }),
  };
});

const FOLDER_ID = '11111111-1111-4111-8111-111111111111';
const UID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const UID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const UID_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function candidate(uid: string, label: string): ConstellationCandidate {
  return {
    uid,
    mergedUids: [],
    mapId: `element:${label}`,
    lastKnownPath: `elements/${label}.md`,
    label,
    kind: 'element',
  };
}

const candidates = [
  candidate(UID_A, '첫 번째'),
  candidate(UID_B, '두 번째'),
  candidate(UID_C, '세 번째'),
];

function item(uid: string, label: string, order: number): LibraryCollectionItem {
  return {
    id: `${order + 4}0000000-0000-4000-8000-000000000000`,
    folderId: FOLDER_ID,
    order,
    label,
    target: { kind: 'ontology', uid, lastKnownPath: `elements/${label}.md` },
  };
}

function saved(name: string, purpose: string, items: LibraryCollectionItem[]): SavedConstellation {
  return {
    folder: {
      id: FOLDER_ID,
      name,
      purpose,
      parentId: null,
      order: 0,
      presentation: 'constellation',
      createdAt: '2026-09-15T00:00:00.000Z',
      updatedAt: '2026-09-15T00:00:00.000Z',
    },
    items,
  };
}

function renderControl(concepts: readonly ConstellationCandidate[] = candidates, selectedSlug: string | null = null) {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <SavedConstellationsControl
        handle={{ kind: 'directory', name: 'vault' } as FileSystemDirectoryHandle}
        candidates={concepts}
        selectedSlug={selectedSlug}
        onFocus={vi.fn()}
        onClear={vi.fn()}
        onPrepare={vi.fn()}
      />
    </IntlProvider>,
  );
}

async function openEditedDraft() {
  fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.openLabel }));
  fireEvent.click(await screen.findByRole('button', { name: /: 편집$/ }));
  fireEvent.change(screen.getByRole('textbox', { name: '이름' }), { target: { value: '내 초안' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /두 번째/ }));
  fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.save }));
  await screen.findByRole('button', { name: '변경 내용 확인' });
}

describe('SavedConstellationsControl — the member picker', () => {
  beforeEach(() => {
    mocks.constellations = [saved('이전 이름', '이전 목적', [item(UID_A, '첫 번째', 0)])];
  });

  it.each([
    ['a selected concept', candidates, candidates[1].mapId, UID_B, '두 번째'],
    ['the last matching map ID', [candidates[0], { ...candidates[1], mapId: candidates[0].mapId }], candidates[0].mapId, UID_B, '두 번째'],
  ] as const)('creates a scope from %s', async (_label, concepts, selectedSlug, expectedUid, expectedLabel) => {
    mocks.save.mockReset();
    mocks.save.mockResolvedValueOnce(FOLDER_ID);
    renderControl(concepts, selectedSlug);
    fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.openLabel }));
    fireEvent.click(await screen.findByTestId('saved-constellations-create'));
    expect(await screen.findByRole('checkbox', { name: new RegExp(expectedLabel) })).toBeChecked();
    fireEvent.change(screen.getByRole('textbox', { name: '이름' }), { target: { value: 'New scope' } });
    fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.save }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0].members).toEqual([expect.objectContaining({ uid: expectedUid })]);
  });

  it.each([
    ['shows a set on the map again with what an edit added', FOLDER_ID, 1],
    ['leaves the map alone when the edited set is not the one shown', null, 0],
  ] as const)('%s', async (_label, activeId, times) => {
    mocks.save.mockReset();
    mocks.save.mockResolvedValueOnce(FOLDER_ID);
    const onFocus = vi.fn();
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <SavedConstellationsControl
          handle={{ kind: 'directory', name: 'vault' } as FileSystemDirectoryHandle}
          candidates={candidates} selectedSlug={null} activeId={activeId} onFocus={onFocus} onClear={vi.fn()} listOpen onListOpenChange={vi.fn()}
        />
      </IntlProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /: 편집$/ }));
    fireEvent.change(screen.getByRole('textbox', { name: '이름' }), { target: { value: '새 이름' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /두 번째/ }));
    fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.save }));
    await waitFor(() => expect(screen.queryByTestId('saved-constellation-editor')).toBeNull());
    expect(onFocus).toHaveBeenCalledTimes(times);
    if (times) expect(onFocus).toHaveBeenCalledWith(FOLDER_ID, new Set([candidates[0]!.mapId, candidates[1]!.mapId]), '새 이름');
  });

  it.each([null, 'element:missing'])('starts with no member when selection is %s', async (selectedSlug) => {
    renderControl(candidates, selectedSlug);
    fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.openLabel }));
    fireEvent.click(await screen.findByTestId('saved-constellations-create'));
    for (const checkbox of await screen.findAllByRole('checkbox')) expect(checkbox).not.toBeChecked();
  });

  it('groups the concepts by domain and keeps the chosen ones above the list', async () => {
    const inOrder = { ...candidates[1], domain: '주문' };
    const order = { ...candidates[2], label: '주문', kind: 'domain' as const };
    renderControl([candidates[0], inOrder, order], candidates[1].mapId);
    fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.openLabel }));
    fireEvent.click(await screen.findByTestId('saved-constellations-create'));

    const groups = within(await screen.findByTestId('constellation-member-picker')).getAllByRole('group');
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual(['주문', '도메인 밖']);
    expect(within(groups[0]).getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)).toEqual(['주문도메인', '두 번째컴포넌트']);

    const chosen = screen.getByRole('group', { name: '고른 개념 1개' });
    fireEvent.click(within(chosen).getByRole('button', { name: '두 번째 빼기' }));
    expect(screen.queryByTestId('constellation-chosen')).toBeNull();
    expect(screen.getByRole('checkbox', { name: /두 번째/ })).not.toBeChecked();
  });

  it('builds no member row until the editor opens, then one per concept', async () => {
    let labelReads = 0;
    const counted = candidates.map((concept) => {
      const copy = { ...concept };
      Object.defineProperty(copy, 'label', { get: () => { labelReads += 1; return concept.label; } });
      return copy;
    });
    renderControl(counted);
    fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.openLabel }));
    expect(labelReads).toBe(0);

    fireEvent.click(await screen.findByRole('button', { name: /: 편집$/ }));
    expect(labelReads).toBeGreaterThanOrEqual(counted.length);
    expect(screen.getByRole('checkbox', { name: /첫 번째/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /두 번째/ })).not.toBeChecked();
  });
});

/**
 * The chip is a disclosure expanding a named region, not a dialog: there is no scrim or focus trap,
 * and a hand-built modal belongs to `dialog.tsx`.
 */
describe('SavedConstellationsControl — the chip expands a named region', () => {
  it('names the region, ties it to the chip, and claims no dialog', () => {
    renderControl();
    const trigger = screen.getByRole('button', { name: koMessages.constellations.openLabel });
    expect(trigger).not.toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: koMessages.constellations.listTitle })).toBeNull();

    fireEvent.click(trigger);

    const region = screen.getByRole('region', { name: koMessages.constellations.listTitle });
    const id = region.getAttribute('id');
    expect(id, 'the region needs an id for aria-controls').toBeTruthy();
    expect(trigger).toHaveAttribute('aria-controls', id!);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('SavedConstellationsControl — opened by another control', () => {
  it('draws no tile of its own and follows the open state it is given, closing on Escape', () => {
    mocks.constellations = [saved('이전 이름', '이전 목적', [item(UID_A, '첫 번째', 0)])];
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const onListOpenChange = vi.fn();
    const props = {
      handle: null,
      candidates,
      selectedSlug: null,
      onFocus: vi.fn(),
      onClear: vi.fn(),
      onPrepare: vi.fn(),
      anchorRef: { current: anchor },
      onListOpenChange,
    };
    const { rerender } = render(
      <IntlProvider locale="ko" messages={koMessages}>
        <SavedConstellationsControl {...props} listOpen={false} />
      </IntlProvider>,
    );
    expect(screen.queryByTestId('saved-constellations-open')).toBeNull();
    expect(screen.queryByRole('region', { name: koMessages.constellations.listTitle })).toBeNull();

    rerender(
      <IntlProvider locale="ko" messages={koMessages}>
        <SavedConstellationsControl {...props} listOpen />
      </IntlProvider>,
    );
    expect(screen.getByRole('region', { name: koMessages.constellations.listTitle })).toBeInTheDocument();
    expect(screen.getByTestId('saved-constellations-control'), 'the title bar rises over the concept list by this mark').toHaveAttribute('data-lane-popover', 'open');
    // The View button opens its own menu there: a pointer press and a keyboard one both close the list.
    fireEvent.pointerDown(anchor);
    expect(onListOpenChange).toHaveBeenLastCalledWith(false);
    onListOpenChange.mockClear();
    fireEvent.click(anchor);
    expect(onListOpenChange).toHaveBeenLastCalledWith(false);
    onListOpenChange.mockClear();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onListOpenChange).toHaveBeenCalledWith(false);
    anchor.remove();
  });
});

describe('SavedConstellationsControl — who can answer', () => {
  it('offers to ask an agent about a set only while one could answer', async () => {
    mocks.constellations = [saved('이전 이름', '이전 목적', [item(UID_A, '첫 번째', 0)])];
    const control = (onPrepare?: () => void) => (
      <IntlProvider locale="ko" messages={koMessages}>
        <SavedConstellationsControl handle={null} candidates={candidates} selectedSlug={null} onFocus={vi.fn()} onClear={vi.fn()} onPrepare={onPrepare} />
      </IntlProvider>
    );
    const { rerender } = render(control());
    fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.openLabel }));
    expect(screen.getByRole('button', { name: /: 편집$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /: 에이전트에게 묻기$/ })).toBeNull();
    rerender(control(vi.fn()));
    expect(screen.getByRole('button', { name: /: 에이전트에게 묻기$/ })).toBeInTheDocument();
  });
});

describe('SavedConstellationsControl conflict recovery', () => {
  beforeEach(() => {
    mocks.save.mockReset();
    mocks.reload.mockReset();
    mocks.remove.mockReset();
    mocks.constellations = [saved('이전 이름', '이전 목적', [item(UID_A, '첫 번째', 0)])];
    mocks.save.mockRejectedValueOnce(new LibraryCollectionsConflictError());
  });

  it('keeps the draft, reviews the latest set, and applies only after the explicit action', async () => {
    const latest = saved('밖에서 바꾼 이름', '밖에서 바꾼 목적', [item(UID_C, '세 번째', 0)]);
    mocks.reload.mockResolvedValue({ status: 'ready', constellations: [latest] });
    mocks.save.mockResolvedValueOnce(FOLDER_ID);
    renderControl();

    await openEditedDraft();
    expect(screen.getByRole('alert')).toHaveTextContent('초안은 그대로 있어요');
    expect(screen.getByRole('textbox', { name: '이름' })).toHaveValue('내 초안');
    expect(endingLosesWords(), 'quitting would lose the draft').toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '변경 내용 확인' }));
    const review = await screen.findByTestId('saved-constellation-conflict-review');
    expect(review).toHaveTextContent('밖에서 바꾼 이름');
    expect(review).toHaveTextContent('밖에서 바꾼 목적');
    expect(review).toHaveTextContent('첫 번째, 두 번째');
    expect(review).toHaveTextContent('세 번째');
    expect(mocks.save).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '이 초안 적용' }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save.mock.calls[1]?.[0]).toMatchObject({
      id: FOLDER_ID,
      name: '내 초안',
      members: expect.arrayContaining([
        expect.objectContaining({ uid: UID_A }),
        expect.objectContaining({ uid: UID_B }),
      ]),
    });
  });

  it('refuses apply after a failed reload and never resurrects a deleted saved ID', async () => {
    mocks.reload
      .mockResolvedValueOnce({ status: 'damaged', error: 'broken latest bytes' })
      .mockResolvedValueOnce({ status: 'ready', constellations: [] });
    mocks.save.mockResolvedValueOnce('99999999-9999-4999-8999-999999999999');
    renderControl();

    await openEditedDraft();
    fireEvent.click(screen.getByRole('button', { name: '변경 내용 확인' }));
    await screen.findByRole('button', { name: '변경 내용 확인' });
    expect(screen.getByRole('alert')).toHaveTextContent('최신 저장 파일을 읽지 못했어요');
    expect(screen.queryByRole('button', { name: '이 초안 적용' })).not.toBeInTheDocument();
    expect(mocks.save).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '변경 내용 확인' }));
    expect(await screen.findByTestId('saved-constellation-conflict-review')).toHaveTextContent('삭제되었어요');
    fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.saveDraftAsNew }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save.mock.calls[1]?.[0]).not.toHaveProperty('id');
  });

  it('asks before Cancel drops a changed draft', async () => {
    renderControl();
    fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.openLabel }));
    fireEvent.click(await screen.findByRole('button', { name: /: 편집$/ }));
    fireEvent.change(screen.getByRole('textbox', { name: '이름' }), { target: { value: '내 초안' } });
    fireEvent.click(screen.getByRole('button', { name: koMessages.constellations.cancel }));
    expect(askedClose()).not.toBeNull();
    act(() => answerAskedClose(false));
    expect(screen.getByTestId('saved-constellation-editor')).toBeInTheDocument();
    expect(screen.getByDisplayValue('내 초안')).toBeInTheDocument();
  });
});
