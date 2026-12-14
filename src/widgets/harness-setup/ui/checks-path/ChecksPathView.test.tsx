import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../../messages/ko.json';
import { scanHarness, type HarnessReport, type HarnessScanPort } from '@/entities/agent-files';

import * as builder from '../../model/checks-path/build-checks-path';
import { HarnessSectionView } from '../HarnessSectionView';
import { useHarnessSetupModel, type HarnessSectionTab } from '../use-harness-setup-model';

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-checks-path');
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

function Section({ tab, report, onAskAgent = null }: { tab: HarnessSectionTab; report: HarnessReport; onAskAgent?: ((prompt: string) => void) | null }) {
  const model = useHarnessSetupModel(report, null, null);
  return (
    <HarnessSectionView tab={tab} model={model} report={report} filter={null} columnsClassName="grid" onResetFilter={() => undefined} onAskAgent={onAskAgent} />
  );
}

function renderSection(report: HarnessReport, tab: HarnessSectionTab = 'checks', onAskAgent: ((prompt: string) => void) | null = null) {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <Section tab={tab} report={report} onAskAgent={onAskAgent} />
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
