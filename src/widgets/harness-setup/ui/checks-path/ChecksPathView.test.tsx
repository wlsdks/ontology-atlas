import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../../messages/ko.json';
import { scanHarness, type HarnessReport, type HarnessScanPort } from '@/entities/agent-files';
import type { HarnessScopes, ScopePushTimes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import * as builder from '../../model/checks-path/build-checks-path';
import { HarnessSectionView } from '../HarnessSectionView';
import { useHarnessSetupModel, type HarnessSectionTab } from '../use-harness-setup-model';

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-checks-path');
const PUSH_FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-push-times');
/** An hour after the fixtures' last push. */
const NOW = new Date('2026-12-15T14:00:00Z');
const RECORD_PATH = '/repo/.git/atlas-push-times.tsv';
const WORKFLOWS = Object.fromEntries(
  readdirSync(join(FIXTURES, 'workflows')).map((file) => [`.github/workflows/${file}`, readFileSync(join(FIXTURES, 'workflows', file), 'utf8')]),
);

const REPOSITORY: Record<string, string> = {
  'package.json': JSON.stringify({ scripts: { lint: 'eslint .' } }),
  '.githooks/pre-push': readFileSync(join(FIXTURES, 'pre-push'), 'utf8'),
  '.githooks/pre-commit': '#!/bin/sh\npnpm lint\n',
  ...WORKFLOWS,
};

function port(files: Record<string, string>): HarnessScanPort {
  const paths = Object.keys(files);
  return {
    async listDir(dir) {
      const prefix = dir ? `${dir}/` : '';
      const names = new Map<string, 'file' | 'directory'>();
      for (const path of paths) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const slash = rest.indexOf('/');
        names.set(slash === -1 ? rest : rest.slice(0, slash), slash === -1 ? 'file' : 'directory');
      }
      return names.size > 0 ? [...names].map(([name, kind]) => ({ name, kind })) : null;
    },
    async readText(path) {
      const text = files[path];
      return text === undefined ? null : { text, lastModified: null };
    },
  };
}

function Section({
  tab,
  report,
  onAskAgent = null,
  scopes = null,
}: {
  tab: HarnessSectionTab;
  report: HarnessReport;
  onAskAgent?: ((prompt: string) => void) | null;
  scopes?: HarnessScopes | null;
}) {
  const model = useHarnessSetupModel(report, null, null);
  return (
    <HarnessSectionView tab={tab} model={model} report={report} filter={null} scopes={scopes} onResetFilter={() => undefined} onAskAgent={onAskAgent} />
  );
}

function renderSection(report: HarnessReport, tab: HarnessSectionTab = 'checks', onAskAgent: ((prompt: string) => void) | null = null, scopes: HarnessScopes | null = null) {
  return render(
    <IntlProvider locale="ko" messages={koMessages} now={NOW}>
      <Section tab={tab} report={report} onAskAgent={onAskAgent} scopes={scopes} />
    </IntlProvider>,
  );
}

const stageTab = (name: string) => within(screen.getByRole('tablist')).getByRole('tab', { name: new RegExp(`^${name}`) });
const detail = () => screen.getByTestId('checks-detail');
const options = () => [...screen.getByRole('tabpanel').querySelectorAll<HTMLElement>('[data-option-key]')];
const rowNamed = (name: RegExp) => options().find((row) => name.test(row.textContent ?? ''))!;
const closeDetail = async () => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByTestId('checks-detail-dialog')).toBeNull());
};

let report: HarnessReport;

beforeEach(async () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
  report = await scanHarness(port(REPOSITORY));
});

afterEach(() => vi.restoreAllMocks());

describe('ChecksPathView', () => {
  it('arrives on Push with no row selected, the first row reachable by Tab, and no detail open', () => {
    renderSection(report);
    expect(stageTab('푸시')).toHaveAttribute('aria-selected', 'true');
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).queryAllByRole('option')).toEqual([]);
    expect(within(panel).queryAllByRole('listbox')).toEqual([]);
    expect(panel.querySelectorAll('[aria-selected]')).toHaveLength(0);
    expect(options()[0]).toHaveAttribute('data-option-key', 'hook:.githooks/pre-push');
    expect(options()[0]).toHaveAttribute('aria-haspopup', 'dialog');
    expect(options().filter((row) => row.tabIndex === 0)).toEqual([options()[0]]);
    expect(screen.queryByTestId('checks-detail-dialog')).toBeNull();
  });

  it('opens a row in a dialog on click, closes it with Escape and returns focus to the row', async () => {
    renderSection(report);
    const row = options()[0]!;
    fireEvent.click(row);
    const dialog = screen.getByTestId('checks-detail-dialog');
    expect(dialog).toHaveAccessibleName('pre-push');
    expect(within(dialog).getByTestId('checks-detail')).toHaveAttribute('data-checks-row-id', 'hook:.githooks/pre-push');
    await closeDetail();
    expect(row).toHaveFocus();
  });

  it('opens the Edit stage\'s shared hook detail in the same dialog', async () => {
    const settings = { hooks: { PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'pnpm lint' }] }] } };
    renderSection(await scanHarness(port({ ...REPOSITORY, '.claude/settings.json': JSON.stringify(settings) })));
    fireEvent.click(stageTab('편집'));
    fireEvent.click(options()[0]!);
    expect(screen.getByTestId('checks-detail-dialog')).toHaveAccessibleName();
  });

  it('opens a detail for every row of every stage, and each row has a name (criterion 6)', async () => {
    renderSection(report);
    for (const name of ['커밋', '푸시', '풀 리퀘스트', '병합 후']) {
      fireEvent.click(stageTab(name));
      const rows = options();
      expect(rows.length, name).toBeGreaterThan(0);
      for (const option of rows) {
        expect(option.textContent?.trim(), option.dataset.optionKey).not.toBe('');
        fireEvent.click(option);
        expect(detail()).toHaveAttribute('data-checks-row-id', option.dataset.optionKey);
        await closeDetail();
      }
    }
  });

  it('moves along the path with the arrow keys and inside a stage with the arrow keys', () => {
    renderSection(report);
    fireEvent.keyDown(stageTab('푸시'), { key: 'ArrowRight' });
    expect(stageTab('풀 리퀘스트')).toHaveAttribute('aria-selected', 'true');
    const [first, second] = options();
    fireEvent.keyDown(first!, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    expect(options().filter((row) => row.tabIndex === 0)).toEqual([second]);
    expect(screen.queryByTestId('checks-detail-dialog')).toBeNull();
  });

  it('from 1040 shows the selected row in the docked inspector, follows the arrow keys, and answers whether CI runs a Push command', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) => ({ matches: query === '(min-width: 1040px)', media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList,
    );
    renderSection(report);
    const inspector = screen.getByTestId('checks-inspector');
    expect(within(inspector).getByTestId('checks-detail')).toHaveAttribute('data-checks-row-id', options()[0]!.dataset.optionKey);
    expect(options()[0]).not.toHaveAttribute('aria-haspopup');
    expect(options()[0]).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(options()[0]!, { key: 'ArrowDown' });
    expect(within(inspector).getByTestId('checks-detail')).toHaveAttribute('data-checks-row-id', options()[1]!.dataset.optionKey);
    expect(screen.queryByTestId('checks-detail-dialog')).toBeNull();
    const marks = [...screen.getByRole('tabpanel').querySelectorAll<HTMLElement>('[data-checks-ci]')].map((mark) => mark.dataset.checksCi);
    expect(marks.length).toBeGreaterThan(0);
    expect(new Set(marks).has('ci')).toBe(true);
    fireEvent.click(rowNamed(/tsc/));
    expect(within(inspector).getByTestId('checks-detail')).toHaveTextContent('CI에서도');
  });

  it('groups Pull request jobs by mark and draws no group without jobs', async () => {
    renderSection(await scanHarness(port({ '.githooks/pre-push': 'pnpm exec tsc -b\n', '.github/workflows/a.yml': 'on: pull_request\njobs:\n  b:\n    runs-on: ubuntu-latest\n    steps:\n      - run: cargo test\n' })));
    fireEvent.click(stageTab('풀 리퀘스트'));
    const groups = [...screen.getByRole('tabpanel').querySelectorAll('[data-checks-group]')].map((group) => group.getAttribute('data-checks-group'));
    expect(groups).toEqual(['ciOnly']);
  });

  it('folds a group past twelve rows and Show all opens it in place', async () => {
    const jobs = Array.from({ length: 14 }, (_, index) => `  j${index}:\n    runs-on: ubuntu-latest\n    steps:\n      - run: cargo test -p c${index}\n`).join('');
    renderSection(await scanHarness(port({ '.githooks/pre-push': 'pnpm lint\n', '.github/workflows/a.yml': `on: pull_request\njobs:\n${jobs}` })));
    fireEvent.click(stageTab('풀 리퀘스트'));
    expect(options()).toHaveLength(12);
    fireEvent.click(screen.getByTestId('checks-group-toggle'));
    expect(options()).toHaveLength(14);
  });

  it('drafts one question naming only the jobs push misses when Ask an agent is pressed (criterion 8)', () => {
    const onAskAgent = vi.fn();
    renderSection(report, 'checks', onAskAgent);
    fireEvent.click(screen.getByTestId('checks-stage-ask'));
    expect(onAskAgent).toHaveBeenCalledTimes(1);
    const prompt = onAskAgent.mock.calls[0]![0] as string;
    expect(prompt).toContain('Rust tests');
    expect(prompt).toContain('Script only');
    expect(prompt).not.toMatch(/- Types \(/);
  });

  it('offers no Ask an agent where no agent can take the draft', () => {
    renderSection(report, 'checks', null);
    expect(screen.queryByTestId('checks-stage-ask')).toBeNull();
  });

  it('says why a job sits in its group and quotes a condition of its own', async () => {
    renderSection(report);
    fireEvent.click(stageTab('풀 리퀘스트'));
    fireEvent.click(rowNamed(/Windows types/));
    expect(detail()).toHaveTextContent(/Windows에서 실행되고/);
    await closeDetail();
    const other = options().find((option) => option.dataset.optionKey === 'job:.github/workflows/job-conditions.yml#other')!;
    fireEvent.click(other);
    expect(detail().querySelector('[data-checks-condition]')).toHaveTextContent("github.repository == 'owner/repo'");
  });

  it('shows every check under a verdict in full, wrapping rather than cut short', async () => {
    renderSection(report);
    fireEvent.click(stageTab('풀 리퀘스트'));
    const chips: HTMLElement[] = [];
    for (const key of options().map((row) => row.dataset.optionKey!)) {
      fireEvent.click(options().find((row) => row.dataset.optionKey === key)!);
      chips.push(...detail().querySelectorAll<HTMLElement>('[data-checks-verdict-list] ul > li:not(:has(button))'));
      await closeDetail();
    }
    expect(chips.length, 'the fixture names checks under some verdict').toBeGreaterThan(0);
    expect(chips.filter((chip) => chip.classList.contains('truncate') || chip.hasAttribute('title')).map((chip) => chip.textContent)).toEqual([]);
  });

  it('writes a command once when its row name already is the whole command', async () => {
    const withScript = await scanHarness(port({ ...REPOSITORY, '.githooks/pre-push': `${REPOSITORY['.githooks/pre-push']}\npnpm lint\n` }));
    renderSection(withScript);
    const row = options().find((option) => option.textContent?.includes('pnpm lint'))!;
    expect(row, 'the hook\'s pnpm lint line is listed on Push').toBeDefined();
    expect(row.textContent?.match(/pnpm lint/g)).toHaveLength(1);
  });

  it('shows an unreadable workflow in place and keeps the others', () => {
    renderSection(report);
    fireEvent.click(stageTab('풀 리퀘스트'));
    expect(rowNamed(/unreadable\.yml/)).toHaveTextContent('YAML을 읽지 못했어요');
    expect(rowNamed(/Rust tests/)).toBeInTheDocument();
  });

  it('draws the five stages empty with the empty copy when the repository has nothing', async () => {
    renderSection(await scanHarness(port({ 'README.md': '# x\n' })));
    expect(within(screen.getByRole('tablist')).getAllByRole('tab')).toHaveLength(5);
    expect(screen.getByRole('tablist').querySelectorAll('[data-empty]')).toHaveLength(5);
    const dots = [...screen.getByRole('tablist').querySelectorAll('[data-checks-dot]')];
    expect(dots).toHaveLength(5);
    expect(dots.filter((dot) => /(^|\s)border(-|\s|$)/.test(dot.className)), 'an empty stage dot is drawn with a ring, the shape a mark uses').toEqual([]);
    expect(screen.getByText(koMessages.harness.checks.empty.title)).toBeInTheDocument();
  });

  it('says no CI folder exists on a CI stage of a repository without workflows', async () => {
    renderSection(await scanHarness(port({ '.githooks/pre-push': 'pnpm lint\n' })));
    fireEvent.click(stageTab('풀 리퀘스트'));
    expect(within(screen.getByRole('tabpanel')).getByText(koMessages.harness.checks.path.noCi)).toBeInTheDocument();
  });

  it('builds the path only while Checks is drawn, once per report (architecture rule)', () => {
    const build = vi.spyOn(builder, 'buildChecksPath');
    const { rerender } = renderSection(report, 'context');
    expect(build).not.toHaveBeenCalled();
    const view = (tab: HarnessSectionTab) => (
      <IntlProvider locale="ko" messages={koMessages}>
        <Section tab={tab} report={report} />
      </IntlProvider>
    );
    rerender(view('checks'));
    expect(build).toHaveBeenCalledTimes(1);
    fireEvent.click(stageTab('커밋'));
    rerender(view('checks'));
    expect(build).toHaveBeenCalledTimes(1);
    build.mockRestore();
  });
});

function scopesWith(pushTimes: ScopePushTimes): HarnessScopes {
  return { platform: 'macos', repository: '/repo', files: [], inlineHooks: [], worktree: { linked: false, unusedLocalFile: null }, localFileGit: null, pushTimes };
}
const recorded = (name: string) => scopesWith({ status: 'read', path: RECORD_PATH, failure: null, text: readFileSync(join(PUSH_FIXTURES, name), 'utf8') });
const noRecord = scopesWith({ status: 'missing', path: RECORD_PATH, failure: null, text: null });
const pushTimesGroup = () => screen.getByRole('tabpanel').querySelector<HTMLElement>('[data-checks-group="pushTimes"]');
const ko = koMessages.harness.checks.push;
const bodyRows = () => [...pushTimesGroup()!.querySelectorAll<HTMLElement>('[role="row"][data-push-row]')];
/** A row's cells; the last push and the range sit in one track wrapper that is not a cell. */
const cellsOf = (row: HTMLElement) =>
  [...row.children].flatMap((cell) => (cell.hasAttribute('data-push-tail') ? [...cell.children] : [cell])).map((cell) => cell.textContent?.trim() ?? '');
const countIn = (selector: string) => bodyRows().map((row) => row.querySelectorAll(selector).length);
const recentOpen = () => screen.getByTestId('checks-push-recent-open');

describe('Push times', () => {
  it('draws one heading row, the whole push, then every lane by its range, each figure from the record (criteria 4 and 6)', () => {
    renderSection(report, 'checks', null, recorded('many-pushes.tsv'));
    const group = pushTimesGroup()!;
    const order = [...screen.getByRole('tabpanel').querySelectorAll('[data-checks-group]')].map((node) => node.getAttribute('data-checks-group'));
    expect(order.slice(0, 2), 'Push times sits right after the pre-push row').toEqual(['hook', 'pushTimes']);
    const table = within(group).getByRole('table', { name: ko.title });
    expect(within(table).getAllByRole('columnheader').map((header) => header.getAttribute('aria-label') ?? header.textContent)).toEqual([
      ko.title,
      '마지막 푸시(feat/push-times), 1시간 전',
      ko.columnRange,
    ]);
    expect(within(table).getAllByRole('row')).toHaveLength(9);
    expect(bodyRows().map(cellsOf)).toEqual([
      ['푸시 전체', '24초 · 목표 1분 30초', '24초–59초'],
      ['unit', '건너뜀 · 같은 내용으로 이미 통과', '4초–53초'],
      ['crates', '실행 안 함', '31초–36초'],
      ['typecheck', '22초', '18초–22초'],
      ['lint', '7초', '7초–10초'],
      ['docs', '2초', '통과 1번'],
      ['rust-fmt', '건너뜀', '아직 통과 없음'],
      ['scripts', '건너뜀 · 이 컴퓨터에 도구 없음', '아직 통과 없음'],
    ]);
    expect(group.textContent).not.toMatch(/median|중앙값|usually|보통/i);
    expect(within(table).getAllByRole('rowheader').map((header) => header.textContent)).toEqual(bodyRows().map((row) => cellsOf(row)[0]));
    // Marks carry no figure and no verdict: hidden from assistive technology, neutral ink.
    const marks = [...group.querySelectorAll<HTMLElement>('[data-range-verdict]')];
    expect(marks).toHaveLength(6);
    expect(marks.every((mark) => mark.getAttribute('aria-hidden') === 'true' && mark.dataset.rangeVerdict === 'watching')).toBe(true);
    expect(group.querySelectorAll('[data-range-before]')).toHaveLength(0);
    // A band from two passes, a bare track for one, nothing for none; a dot only where the last push ran it.
    expect(countIn('[data-range-band]')).toEqual([1, 1, 1, 1, 1, 0, 0, 0]);
    expect(countIn('[data-range-track]')).toEqual([1, 1, 1, 1, 1, 1, 0, 0]);
    expect(countIn('[data-range-after]')).toEqual([1, 0, 0, 1, 1, 1, 0, 0]);
    // Every row is static; the one control is the heading's Recent pushes.
    expect(countIn('button')).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(recentOpen()).toHaveAccessibleName('최근 푸시 10개');
    expect(recentOpen().className).toContain('--color-text-tertiary');
    expect(recentOpen().querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('keeps the budget in the Whole push cell, quieter than the time, and warns only with its words when over', () => {
    const { unmount } = renderSection(report, 'checks', null, recorded('many-pushes.tsv'));
    const cell = pushTimesGroup()!.querySelector<HTMLElement>('[data-push-last="time"]')!;
    const [time, budget] = [...cell.children] as HTMLElement[];
    expect([time!.textContent, budget!.textContent]).toEqual(['24초', ' · 목표 1분 30초']);
    expect(time!.className).toContain('--color-text-secondary');
    expect(budget!.className).toContain('--color-text-tertiary');
    // Whole push leads by weight, not by a brighter ink than the rows' names.
    const name = within(pushTimesGroup()!).getAllByRole('rowheader')[0]!;
    expect(name.className).toContain('--color-text-secondary');
    expect(name.className).not.toContain('--color-text-primary');
    unmount();
    renderSection(report, 'checks', null, recorded('over-budget.tsv'));
    const over = pushTimesGroup()!.querySelector<HTMLElement>('[data-push-last="overBudget"]')!;
    const [overTime, words] = [...over.children] as HTMLElement[];
    expect([overTime!.textContent, words!.textContent]).toEqual(['2분 1초', ' · 목표 1분 30초 넘음']);
    expect(overTime!.className).not.toContain('--color-status-warning');
    expect(words!.className).toContain('--color-status-warning');
  });

  it.each([
    ['one-push.tsv', ['푸시 전체', '23초 · 목표 1분 30초', '통과 1번']],
    ['failed-lane.tsv', ['푸시 전체', '실패 · 24초', '25초–28초']],
    ['over-budget.tsv', ['푸시 전체', '2분 1초 · 목표 1분 30초 넘음', '25초–2분 1초']],
  ])('%s: the Whole push row says what the last push line holds', (name, whole) => {
    renderSection(report, 'checks', null, recorded(name));
    expect(cellsOf(bodyRows()[0]!)).toEqual(whole);
  });

  it('says one pass with its time when it is not the last push\'s run, and draws no track for a lane that never passed', () => {
    const text = 'lane\tunit\tpass\t4\nlane\tdocs\tfail\t3\npush\t1797296400\tpass\t5\tmain\nlane\tunit\tfail\t2\nlane\tdocs\tfail\t3\npush\t1797300000\tfail\t3\tmain\n';
    renderSection(report, 'checks', null, scopesWith({ status: 'read', path: RECORD_PATH, failure: null, text }));
    expect(bodyRows().map(cellsOf)).toEqual([
      ['푸시 전체', '실패 · 3초', '5초 · 통과 1번'],
      ['docs', '실패 · 3초', '아직 통과 없음'],
      ['unit', '실패 · 2초', '4초 · 통과 1번'],
    ]);
    expect(countIn('[data-range-track]')).toEqual([1, 0, 1]);
    expect(countIn('[data-range-band]')).toEqual([0, 0, 0]);
  });

  it('inks a failure as an error, each with its word', () => {
    renderSection(report, 'checks', null, recorded('failed-lane.tsv'));
    const failed = pushTimesGroup()!.querySelectorAll<HTMLElement>('[data-push-last="failed"]');
    expect([...failed].map((cell) => (cell.querySelector('span') ?? cell).className.includes('--color-danger-text'))).toEqual([true, true]);
  });

  it('names the first of several branches and how many more, and no branch when there was none', () => {
    const { unmount } = renderSection(report, 'checks', null, recorded('several-branches.tsv'));
    const header = screen.getByTestId('checks-push-last-header');
    expect(header).toHaveTextContent('마지막 푸시(feat/push-times 외 2개), ');
    expect(header.querySelector('.font-mono')).toHaveTextContent(/^feat\/push-times$/);
    expect(header.title).toBe(header.textContent);
    unmount();
    renderSection(report, 'checks', null, recorded('no-branch.tsv'));
    expect(screen.getByTestId('checks-push-last-header').textContent).toMatch(/^마지막 푸시, /);
  });

  it('with no record, says so beside pre-push and drafts the writer without sending (criterion 8)', () => {
    const onAskAgent = vi.fn();
    renderSection(report, 'checks', onAskAgent, noRecord);
    const group = pushTimesGroup()!;
    expect(group).toHaveTextContent('아직 푸시 시간이 없어요. 에이전트가 .githooks/pre-push 훅이');
    fireEvent.click(within(group).getByRole('button', { name: ko.askRecord }));
    expect(onAskAgent).toHaveBeenCalledTimes(1);
    const prompt = onAskAgent.mock.calls[0]![0] as string;
    expect(prompt).toContain('이 저장소의 .githooks/pre-push 훅이');
    expect(prompt).toContain('lane<TAB>이름<TAB>pass|fail|skip<TAB>초[<TAB>이유]');
    expect(prompt).toContain('atlas-push-times.tsv');
  });

  it('draws no group with no record and no pre-push, and keeps Push hollow', async () => {
    renderSection(await scanHarness(port({ '.githooks/pre-commit': 'pnpm lint\n' })), 'checks', null, noRecord);
    fireEvent.click(stageTab('푸시'));
    expect(pushTimesGroup()).toBeNull();
    expect(stageTab('푸시')).toHaveAttribute('data-empty');
  });

  it('draws a record a hook Atlas does not read wrote, and Push is not hollow', async () => {
    renderSection(await scanHarness(port({ '.githooks/pre-commit': 'pnpm lint\n' })), 'checks', null, recorded('one-push.tsv'));
    expect(stageTab('푸시')).toHaveAttribute('aria-selected', 'true');
    expect(stageTab('푸시')).not.toHaveAttribute('data-empty');
    expect(bodyRows()).toHaveLength(5);
  });

  it.each([
    ['a folder at its name', { status: 'unreadable', path: RECORD_PATH, failure: 'not-a-file', text: null }],
    ['bytes that are not UTF-8', { status: 'invalid', path: RECORD_PATH, failure: null, text: null }],
    ['no valid push line', { status: 'read', path: RECORD_PATH, failure: null, text: 'lane\tunit\tpass\t6\n' }],
  ] as const)('names the record it could not read (%s) and keeps the rest of Push (criterion 7)', (_, pushTimes) => {
    renderSection(report, 'checks', null, scopesWith(pushTimes));
    const unreadable = screen.getByTestId('checks-push-unreadable');
    expect(unreadable).toHaveTextContent('이 저장소 Git 폴더의 atlas-push-times.tsv 파일을 읽지 못했어요.');
    expect(within(unreadable).getByText(RECORD_PATH)).toBeInTheDocument();
    expect(within(unreadable).getByRole('button', { name: koMessages.harness.loop.copyPath })).toBeInTheDocument();
    expect(options()[0]).toHaveAttribute('data-option-key', 'hook:.githooks/pre-push');
  });

  it('bound below the repository\'s top, says where push times are read and never offers to set recording up', () => {
    renderSection(report, 'checks', null, scopesWith({ status: 'no-git-folder', path: null, failure: null, text: null }));
    const group = pushTimesGroup()!;
    const line = within(group).getByTestId('checks-push-no-git-folder');
    expect(line).toHaveTextContent(ko.noGitFolder);
    expect(line.className).toContain('--color-text-tertiary');
    expect(group.textContent).not.toContain(ko.none.split('.')[0]!);
    expect(within(group).queryByTestId('checks-push-ask-record')).toBeNull();
    expect(within(group).queryByRole('button')).toBeNull();
    expect(group.querySelector('[data-push-row]')).toBeNull();
    expect(options()[0]).toHaveAttribute('data-option-key', 'hook:.githooks/pre-push');
  });

  it('shows the record\'s path without characters a reader cannot see', () => {
    // A folder name can hold a right-to-left override, a zero-width space or a line break.
    const path = '/Users/probe/\u202Egpj.\u200Bstore\nfront/.git/atlas-push-times.tsv';
    renderSection(report, 'checks', null, scopesWith({ status: 'unreadable', path, failure: 'not-a-file', text: null }));
    const shown = screen.getByTestId('checks-push-unreadable').querySelector<HTMLElement>('.font-mono')!;
    expect(shown.textContent).toBe('/Users/probe/gpj.store front/.git/atlas-push-times.tsv');
    expect(shown.title).toBe(shown.textContent);
  });
});

describe('Recent pushes', () => {
  it('opens from the heading button with each push as when, branch, time, then what it skipped and why, and gives focus back', async () => {
    renderSection(report, 'checks', null, recorded('many-pushes.tsv'));
    const button = recentOpen();
    button.focus();
    fireEvent.click(button);
    const dialog = await screen.findByTestId('checks-recent-pushes-dialog');
    expect(dialog).toHaveAccessibleName(ko.recent.title);
    const lines = [...dialog.querySelectorAll<HTMLElement>('[data-recent-push]')];
    expect(lines).toHaveLength(10);
    expect(cellsOf(lines[0]!)).toEqual(['1시간 전', 'feat/push-times', '24초', '건너뜀: unit(이미 통과), scripts(도구 없음), rust-fmt']);
    expect(cellsOf(lines[1]!)[1]).toBe('docs/lane-budgets');
    expect(cellsOf(lines[2]!)[1]).toBe('fix/lane-order');
    expect(within(dialog).getByText(RECORD_PATH)).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('checks-recent-pushes-dialog')).toBeNull());
    expect(button).toHaveFocus();
  });

  it('warns on an over-budget push\'s time with the budget it passed', async () => {
    renderSection(report, 'checks', null, recorded('over-budget.tsv'));
    fireEvent.click(recentOpen());
    const dialog = await screen.findByTestId('checks-recent-pushes-dialog');
    const times = [...dialog.querySelectorAll<HTMLElement>('[data-recent-time]')];
    expect(times.map((cell) => [cell.textContent, cell.dataset.recentTime])).toEqual([
      ['2분 1초 · 목표 1분 30초 넘음', 'warning'],
      ['28초', 'value'],
      ['27초', 'value'],
      ['26초', 'value'],
      ['25초', 'value'],
    ]);
    expect(times[0]!.className).toContain('--color-status-warning');
  });
});
