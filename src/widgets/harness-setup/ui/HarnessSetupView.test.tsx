import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../messages/ko.json';
import { scanHarness, type HarnessReport, type HarnessScanPort } from '@/entities/agent-files';

import { HarnessSetupView } from './HarnessSetupView';

const FILES: Record<string, string> = {
  'AGENTS.md': '# repo\n',
  '.claude/rules/api.md': '# api\n',
  '.claude/settings.json': JSON.stringify({
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '.claude/hooks/gone.sh' }] }] },
  }),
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
const scrolled = vi.fn();
const originalMatchMedia = window.matchMedia;

beforeEach(async () => {
  report = await scanHarness(port());
  scrolled.mockClear();
  Element.prototype.scrollIntoView = scrolled;
  /* A desktop slot, so the view lays the list beside the detail and takes its reveal branches. */
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
  window.matchMedia = ((query: string) => ({ ...originalMatchMedia(query), matches: true })) as typeof window.matchMedia;
});

afterEach(() => {
  vi.restoreAllMocks();
  window.matchMedia = originalMatchMedia;
});

const itemsTitle = () => document.getElementById('harness-items-title')?.textContent ?? '';

function renderView(props: { initialCategory?: string; reveal?: boolean; onAskAgent?: (prompt: string) => void }) {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <HarnessSetupView report={report} sourceRoot="~/repo" {...props} />
    </IntlProvider>,
  );
}

describe('HarnessSetupView', () => {
  it('names the kinds the repository has none of in one quiet line per stage, not as empty cells', () => {
    renderView({});
    const context = document.querySelector<HTMLElement>('[data-harness-stage="context"]')!;
    // This repository has no skills, subagents or MCP config: none is drawn as a cell.
    for (const id of ['skills', 'subagents', 'mcp']) expect(context.querySelector(`[data-harness-group="${id}"]`)).toBeNull();
    const line = context.querySelector('[data-harness-absent]')!;
    expect(line.textContent).toContain(koMessages.harness.groups.skills);
    expect(line.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    // Read once, outside the listbox.
    expect(context.querySelector('p.sr-only')!.textContent).toBe(line.textContent);
    expect(context.querySelector('[data-harness-group="instructions"]')).not.toBeNull();
  });

  it('opens on the problem by default, and on the named category when one is given', () => {
    const { unmount } = renderView({});
    expect(itemsTitle()).toContain(koMessages.harness.groups.blockingHooks);
    unmount();
    renderView({ initialCategory: 'context:instructions' });
    expect(itemsTitle()).toContain(koMessages.harness.groups.instructions);
  });

  it('scrolls the chosen row into view and focuses the problem row it shows', async () => {
    renderView({ initialCategory: 'context:instructions' });
    expect(screen.getByTestId('harness-setup').dataset.harnessLayout).toBe('regular');
    expect(scrolled).toHaveBeenCalled();
    fireEvent.click(document.querySelector('[data-harness-problem]')!);
    await act(() => new Promise((done) => requestAnimationFrame(() => done(undefined))));
    expect(document.activeElement?.getAttribute('data-option-key')).toBeTruthy();
  });

  it('with reveal off, neither scrolls its host page nor moves focus', async () => {
    renderView({ initialCategory: 'context:instructions', reveal: false });
    const before = document.activeElement;
    fireEvent.click(document.querySelector('[data-harness-problem]')!);
    await act(() => new Promise((done) => requestAnimationFrame(() => done(undefined))));
    expect(scrolled).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(before);
    expect(itemsTitle()).toContain(koMessages.harness.groups.blockingHooks);
  });

  it('when wide, lists every item under its stage and keeps the detail beside them, with no list pane', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(2256);
    renderView({});
    expect(screen.getByTestId('harness-setup').dataset.harnessLayout).toBe('wide');
    expect(screen.queryByTestId('harness-items')).toBeNull();
    const rows = screen.getByTestId('harness-stage-items');
    fireEvent.click(rows.querySelector('[data-harness-item="file:AGENTS.md"]')!);
    expect(screen.getByTestId('harness-item-detail').dataset.harnessItem).toBe('file:AGENTS.md');
    expect(document.querySelector('[data-option-key="context:instructions"]')).toHaveAttribute('aria-selected', 'true');
  });

  it('marks the config line that calls a missing script', () => {
    renderView({});
    const hit = document.querySelector('[data-harness-config-hit="missing"]');
    expect(hit?.textContent).toBe(`${' '.repeat(12)}"command": ".claude/hooks/gone.sh"`);
    /* The fixture's settings file is one line: split to be read, so no line number claims the disk. */
    expect(hit?.hasAttribute('data-harness-config-line')).toBe(false);
    expect(screen.getByTestId('harness-config-preview')).toHaveAttribute('data-harness-config-reformatted', 'true');
    expect(document.querySelector('[data-harness-chain-link="broken"]')).not.toBeNull();
  });

  it('offers the fix request only on a problem and only when an agent can take it, as a draft prompt', () => {
    const ask = vi.fn();
    const { unmount } = renderView({ onAskAgent: ask });
    fireEvent.click(screen.getByTestId('harness-ask-agent'));
    expect(ask).toHaveBeenCalledTimes(1);
    const [prompt] = ask.mock.calls[0]! as [string];
    expect(prompt).toContain('.claude/hooks/gone.sh');
    expect(prompt).toContain('.claude/settings.json');
    unmount();

    renderView({ initialCategory: 'context:instructions', onAskAgent: ask });
    expect(screen.queryByTestId('harness-ask-agent')).toBeNull();
  });

  it('draws no fix request without an agent', () => {
    renderView({});
    expect(screen.queryByTestId('harness-ask-agent')).toBeNull();
    expect(screen.getByTestId('harness-copy-path')).toBeVisible();
  });
});
