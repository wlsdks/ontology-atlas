import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../../messages/ko.json';
import type { HarnessConflicts } from '@/entities/harness-conflicts';
import type { ComparedBranch, HarnessConflictsRead } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';

import { ConflictsHeaderActions } from './ConflictsHeaderActions';
import { HarnessConflictsView } from './HarnessConflictsView';

type Read = Extract<HarnessConflictsRead, { state: 'read' }>;

const branch = (name: string, patch: Partial<ComparedBranch> = {}): ComparedBranch => ({ branch: name, path: `/work/${name}`, agent: null, ahead: 1, ...patch });
const read = (compared: ComparedBranch[]): Read => ({
  state: 'read',
  readAtMs: Date.UTC(2026, 11, 14, 9, 14),
  base: 'main',
  branches: compared.length,
  compared,
  pairs: [],
  clean: [],
  untried: [],
});
const conflictsOf = (answer: HarnessConflictsRead, patch: Partial<HarnessConflicts> = {}): HarnessConflicts => ({
  answer,
  last: answer.state === 'read' ? answer : null,
  refused: false,
  again: false,
  count: answer.state === 'read' ? 0 : null,
  drawn: answer.state !== 'oneWorktree',
  compareAgain: vi.fn(),
  ...patch,
});

const inKorean = (children: React.ReactNode) =>
  render(
    <IntlProvider locale="ko" messages={koMessages} timeZone="Asia/Seoul" now={new Date(Date.UTC(2026, 11, 14, 10, 0))}>
      {children}
    </IntlProvider>,
  );

describe('HarnessConflictsView without a collision', () => {
  it.each([
    [1, [branch('feat/a')], '브랜치 1개를 main 브랜치와 비교했어요. 커밋한 변경만 비교해요.'],
    [2, [branch('feat/a'), branch('feat/b')], '브랜치 2개를 서로, 그리고 main 브랜치와 비교했어요. 커밋한 변경만 비교해요.'],
    [3, [branch('feat/a'), branch('feat/b'), branch('feat/c')], '브랜치 3개를 서로, 그리고 main 브랜치와 비교했어요. 커밋한 변경만 비교해요.'],
  ])('says with %i compared branches whom each was compared with', (_count, compared, sentence) => {
    inKorean(<HarnessConflictsView listSeat={null} repoRoot={null} conflicts={conflictsOf(read(compared))} />);
    expect(screen.getByText(sentence)).toBeTruthy();
  });

  it('names the time of the comparison alone, with no count beside it and no hollow dot', () => {
    inKorean(<HarnessConflictsView listSeat={null} repoRoot={null} conflicts={conflictsOf(read([branch('feat/a')]))} />);
    const status = screen.getByTestId('harness-conflicts-status');
    expect(status.textContent).toMatch(/^오후 6:14에 비교$/);
    expect(document.querySelector('[data-state-dot="fine"]')).toBeNull();
  });

  it('lists each compared branch with its folder, its agent, its commits ahead and no conflict with the base', () => {
    const compared = [branch('feat/a', { agent: 'codex', ahead: 3 }), branch('detached 1234567', { path: null, ahead: null })];
    inKorean(<HarnessConflictsView listSeat={null} repoRoot={null} conflicts={conflictsOf(read(compared))} />);
    const list = screen.getByTestId('harness-conflicts-compared');
    expect(within(list).getByRole('heading').textContent).toBe('비교한 브랜치2');
    const [first, second] = within(list).getAllByTestId('harness-conflicts-compared-row');
    expect(first?.textContent).toContain('/work/feat/a');
    expect(first?.textContent).toContain('Codex 작업 중');
    expect(first?.textContent).toContain('앞선 커밋 3');
    expect(first?.textContent).toContain('main 브랜치와 충돌 없음');
    expect(second?.textContent).toBe('detached 1234567main 브랜치와 충돌 없음');
    expect(within(list).queryAllByRole('button')).toEqual([]);
  });

  it('claims no conflict with the base only for a branch whose pair with it was compared', () => {
    const answer = read([branch('feat/a'), branch('feat/b')]);
    const untried = [{ id: 'u', a: 'feat/b', b: 'main', files: ['src/a.ts'], reason: 'uncommitted' as const, branch: 'feat/b' }];
    inKorean(<HarnessConflictsView listSeat={null} repoRoot={null} conflicts={conflictsOf({ ...answer, clean: [{ id: 'c', a: 'feat/a', b: 'feat/b', files: [] }], untried })} />);
    const rows = within(screen.getByTestId('harness-conflicts-compared')).getAllByTestId('harness-conflicts-compared-row');
    const row = (name: string) => rows.find((entry) => entry.dataset.branch === name)!;
    expect(row('feat/a').textContent).toContain('main 브랜치와 충돌 없음');
    expect(row('feat/b').textContent).not.toContain('충돌 없음');
    expect(row('feat/b').textContent).toContain('main 브랜치와는 아직 비교하지 못함');
  });

  it('never says there is no conflict when the only pair failed', () => {
    const untried = [{ id: 'u', a: 'feat/a', b: 'main', files: [], reason: 'failed' as const, branch: null }];
    inKorean(<HarnessConflictsView listSeat={null} repoRoot={null} conflicts={conflictsOf({ ...read([]), branches: 1, untried })} />);
    const page = screen.getByTestId('harness-conflicts');
    expect(screen.getByTestId('harness-conflicts-title').textContent).toContain('브랜치를 비교하지 못했어요');
    expect(page.textContent).toContain('비교할 1쌍을 하나도 비교하지 못해서');
    expect(page.textContent).not.toContain('충돌하는 브랜치가 없어요');
    expect(page.textContent).not.toContain('비교했어요');
    expect(screen.getByTestId('harness-conflicts-status').textContent).toMatch(/에 시도$/);
    expect(screen.getByTestId('harness-conflicts-untried').textContent).toContain('feat/a');
  });

  it('counts only the compared pairs when some were not', () => {
    const untried = [{ id: 'u', a: 'feat/b', b: 'main', files: [], reason: 'failed' as const, branch: null }];
    inKorean(<HarnessConflictsView listSeat={null} repoRoot={null} conflicts={conflictsOf({ ...read([branch('feat/a'), branch('feat/b')]), untried })} />);
    expect(screen.getByTestId('harness-conflicts-title').textContent).toContain('지금까지 찾은 충돌은 없어요');
    expect(screen.getByText('3쌍 중 2쌍을 비교했어요. 나머지는 이유와 함께 아래에 있어요. 커밋한 변경만 비교해요.')).toBeTruthy();
  });

  it('draws no compared rows while a pair collides', () => {
    const answer = read([branch('feat/a')]);
    const side = (name: string, path: string | null) => ({ branch: name, path, head: 'abc', committedAtMs: 0, agent: null, inProgress: false, uncommittedFiles: 0 });
    const pair = { id: 'p', a: side('feat/a', '/work/feat/a'), b: side('main', null), bIsBase: true, quiet: [], files: [] };
    inKorean(<HarnessConflictsView listSeat={null} repoRoot={null} conflicts={conflictsOf({ ...answer, pairs: [pair] })} />);
    expect(screen.queryByTestId('harness-conflicts-compared')).toBeNull();
    expect(screen.getByTestId('harness-conflicts-pane')).toBeTruthy();
  });
});

describe('ConflictsHeaderActions', () => {
  it('compares again on a press, and draws nothing before an answer or for one worktree', () => {
    const conflicts = conflictsOf(read([branch('feat/a')]));
    const { unmount } = inKorean(<ConflictsHeaderActions conflicts={conflicts} />);
    fireEvent.click(screen.getByTestId('harness-conflicts-again'));
    expect(conflicts.compareAgain).toHaveBeenCalledTimes(1);
    unmount();
    inKorean(
      <>
        <ConflictsHeaderActions conflicts={{ ...conflicts, answer: null }} />
        <ConflictsHeaderActions conflicts={conflictsOf({ state: 'oneWorktree' })} />
      </>,
    );
    expect(screen.queryByTestId('harness-conflicts-again')).toBeNull();
  });
});
