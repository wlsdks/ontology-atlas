import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it } from 'vitest';

import koMessages from '../../../../messages/ko.json';
import { scanHarness, type HarnessReport, type HarnessScanPort } from '@/entities/agent-files';

import type { ToolFilter } from '../model/harness-setup';
import { HarnessSectionView } from './HarnessSectionView';
import { useHarnessSetupModel, type HarnessSectionTab } from './use-harness-setup-model';

/** An indented settings file whose blocking hook is called on line 21 of 30 and names a script the disk lacks. */
const SETTINGS = JSON.stringify(
  {
    permissions: { allow: ['Bash(pnpm test:*)'], deny: ['Read(./.env*)', 'Read(./secrets/**)'], ask: [] },
    hooks: {
      PreToolUse: [
        {
          matcher: 'Bash',
          hooks: [
            { type: 'command', command: 'echo first' },
            { type: 'command', command: 'echo second' },
            { type: 'command', command: '.claude/hooks/gone.sh' },
          ],
        },
      ],
    },
  },
  null,
  2,
);

const FILES: Record<string, string> = {
  'AGENTS.md': Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join('\n'),
  'CLAUDE.md': '@AGENTS.md\n',
  '.claude/settings.json': SETTINGS,
};

function port(): HarnessScanPort {
  const paths = Object.keys(FILES);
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
      const text = FILES[path];
      return text === undefined ? null : { text, lastModified: null };
    },
  };
}

let report: HarnessReport;

beforeEach(async () => {
  report = await scanHarness(port());
});

function Section({ tab, filter = null }: { tab: HarnessSectionTab; filter?: ToolFilter }) {
  const model = useHarnessSetupModel(report, null, filter);
  return (
    <HarnessSectionView tab={tab} model={model} report={report} filter={filter} columnsClassName="grid" onResetFilter={() => undefined} />
  );
}

function renderSection(tab: HarnessSectionTab, filter: ToolFilter = null) {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <Section tab={tab} filter={filter} />
    </IntlProvider>,
  );
}

describe('HarnessSectionView previews', () => {
  it('shows a hook’s config as 8 lines around its calling line, and the whole file in a dialog', async () => {
    renderSection('guardrails');
    const detail = screen.getByTestId('harness-item-detail');
    expect(detail.getAttribute('data-harness-item')).toMatch(/gone\.sh$/);
    const preview = within(detail).getByTestId('harness-config-preview');
    const lines = preview.querySelectorAll('[data-harness-config-line]');
    expect(lines).toHaveLength(8);
    expect(preview.querySelector('[data-harness-config-hit]')).toHaveTextContent('.claude/hooks/gone.sh');

    const showAll = within(detail).getByTestId('harness-show-all');
    showAll.focus();
    fireEvent.click(showAll);
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelectorAll('[data-harness-config-line]')).toHaveLength(SETTINGS.split('\n').length);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(showAll));
  });

  it('shows a long file’s first 8 lines and counts the rest', () => {
    renderSection('context');
    fireEvent.click(document.querySelector('[data-option-key="file:AGENTS.md"]')!);
    const detail = screen.getByTestId('harness-detail-pane');
    const excerpt = within(detail).getByRole('group', { name: 'AGENTS.md' });
    expect(excerpt.textContent).toContain('line 8');
    expect(excerpt.textContent).not.toContain('line 9');
    expect(detail).toHaveTextContent('처음 8줄 · 전체 20줄');
  });

  it('names an excerpt of 8 lines or fewer in full, with no Show all', () => {
    renderSection('context');
    fireEvent.click(document.querySelector('[data-option-key="file:CLAUDE.md"]')!);
    const detail = screen.getByTestId('harness-detail-pane');
    expect(within(detail).queryByTestId('harness-show-all')).toBeNull();
    expect(detail).toHaveTextContent('1줄');
  });
});

describe('HarnessSectionView problems and the tool chip', () => {
  it('lists the section’s problem and selects its row from Show', () => {
    renderSection('guardrails');
    const problems = screen.getByTestId('harness-problems');
    expect(problems).toHaveTextContent('고칠 것 1개');
    fireEvent.click(document.querySelector('[data-harness-group="permissions"] [role="option"]')!);
    fireEvent.click(within(problems).getByTestId('harness-problem-show'));
    expect(screen.getByTestId('harness-item-detail').getAttribute('data-harness-item')).toMatch(/gone\.sh$/);
  });

  it('says a tool has nothing on a tab, rather than an empty table', () => {
    renderSection('guardrails', 'cursor');
    expect(screen.getByTestId('harness-none-for-tool')).toHaveTextContent('Cursor');
    expect(screen.queryByTestId('harness-items')).toBeNull();
  });
});
