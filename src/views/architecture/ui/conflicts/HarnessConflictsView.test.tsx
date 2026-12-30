import { fireEvent, render, screen } from '@testing-library/react';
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
  it('says that every branch may go on, and names no time beside it', () => {
    inKorean(<HarnessConflictsView repoRoot={null} openFolder={null} conflicts={conflictsOf(read([branch('feat/a'), branch('feat/b')]))} />);
    expect(screen.getByText('브랜치 2개 모두 main까지 충돌 없이 머지돼요. 커밋한 변경만 비교했고, 빌드와 테스트는 확인하지 않았어요.')).toBeTruthy();
    expect(screen.getByTestId('harness-conflicts-status').textContent).toBe('');
  });

  it('claims no conflict only for a branch whose every pair was compared', () => {
    const untried = [{ id: 'u', a: 'feat/b', b: 'main', files: ['src/a.ts'], reason: 'uncommitted' as const, branch: 'feat/b' }];
    inKorean(<HarnessConflictsView repoRoot={null} openFolder={null} conflicts={conflictsOf({ ...read([branch('feat/a'), branch('feat/b')]), untried })} />);
    const row = (name: string) => screen.getAllByTestId('harness-conflicts-branch').find((entry) => entry.dataset.branch === name)!;
    expect(row('feat/a').textContent).toContain('main 브랜치와 충돌 없음');
    expect(row('feat/b').textContent).not.toContain('충돌 없음');
    expect(row('feat/b').textContent).toContain('커밋하지 않은 변경이 있어 비교하지 못했어요');
  });

  it('never says there is no conflict when the only pair failed', () => {
    const untried = [{ id: 'u', a: 'feat/a', b: 'main', files: [], reason: 'failed' as const, branch: null }];
    inKorean(<HarnessConflictsView repoRoot={null} openFolder={null} conflicts={conflictsOf({ ...read([]), branches: 1, untried })} />);
    const page = screen.getByTestId('harness-conflicts');
    expect(screen.getByTestId('harness-conflicts-title').textContent).toContain('브랜치를 비교하지 못했어요');
    expect(page.textContent).toContain('비교할 1쌍을 하나도 비교하지 못해서');
    expect(page.textContent).not.toContain('충돌하는 브랜치가 없어요');
    expect(page.textContent).not.toContain('비교했어요');
    expect(screen.getByTestId('harness-conflicts-branch').dataset.standing).toBe('untried');
  });

  it('counts only the compared pairs when some were not', () => {
    const untried = [{ id: 'u', a: 'feat/b', b: 'main', files: [], reason: 'failed' as const, branch: null }];
    inKorean(<HarnessConflictsView repoRoot={null} openFolder={null} conflicts={conflictsOf({ ...read([branch('feat/a'), branch('feat/b')]), untried })} />);
    expect(screen.getByTestId('harness-conflicts-title').textContent).toContain('지금까지 찾은 충돌은 없어요');
    expect(screen.getByText('3쌍 중 2쌍을 비교했어요. 나머지는 이유와 함께 아래에 있어요. 커밋한 변경만 비교해요.')).toBeTruthy();
  });
});

describe('ConflictsHeaderActions', () => {
  it('compares again on a press, and draws nothing before an answer or for one worktree', () => {
    const conflicts = conflictsOf(read([branch('feat/a')]));
    const { unmount } = inKorean(<ConflictsHeaderActions conflicts={conflicts} />);
    expect(screen.getByTestId('harness-conflicts-again').title).toMatch(/^오후 6:14에 비교$/);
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
