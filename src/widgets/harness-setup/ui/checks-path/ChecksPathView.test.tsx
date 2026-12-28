import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../../messages/ko.json';
import type { HarnessReport } from '@/entities/agent-files';
import type { HarnessScopes, ScopePushTimes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import * as builder from '../../model/checks-path/build-checks-path';
import { HarnessSectionView } from '../HarnessSectionView';
import { useHarnessSetupModel, type HarnessSectionTab } from '../use-harness-setup-model';

import { reportOf } from '../../../../../tests/helpers/agent-file-scan-program';

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-checks-path');
/** An hour after the fixtures' last push. */
const NOW = new Date('2026-12-15T14:00:00Z');
const WORKFLOWS = Object.fromEntries(
  readdirSync(join(FIXTURES, 'workflows')).map((file) => [`.github/workflows/${file}`, readFileSync(join(FIXTURES, 'workflows', file), 'utf8')]),
);

const REPOSITORY: Record<string, string> = {
  'package.json': JSON.stringify({ scripts: { lint: 'eslint .' } }),
  '.githooks/pre-push': readFileSync(join(FIXTURES, 'pre-push'), 'utf8'),
  '.githooks/pre-commit': '#!/bin/sh\npnpm lint\n',
  ...WORKFLOWS,
};

function Section({
  tab,
  report,
  onAskAgent = null,
  scopes = null,
  scrollScope = null,
}: {
  tab: HarnessSectionTab;
  report: HarnessReport;
  onAskAgent?: ((prompt: string) => void) | null;
  scopes?: HarnessScopes | null;
  scrollScope?: string | null;
}) {
  const model = useHarnessSetupModel(report, null, null);
  return (
    <HarnessSectionView tab={tab} model={model} report={report} filter={null} scopes={scopes} renderDocument={() => null} onResetFilter={() => undefined} onAskAgent={onAskAgent} scrollScope={scrollScope} />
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

let report: HarnessReport;

beforeEach(async () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
  report = await reportOf(REPOSITORY);
});

afterEach(() => vi.restoreAllMocks());

describe('ChecksPathView', () => {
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

  it('stands where the person left the list when they come back to Harness', () => {
    // jsdom lays nothing out, so the pane is given a height its rows overflow.
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
    const page = (
      <IntlProvider locale="ko" messages={koMessages} now={NOW}>
        <Section tab="checks" report={report} scrollScope="/work/shop" />
      </IntlProvider>
    );
    const pane = () => document.querySelector<HTMLElement>('[data-harness-pane="list"]')!;
    const { unmount } = render(page);
    pane().scrollTop = 134;
    fireEvent.scroll(pane());
    unmount();
    render(page);
    expect(pane().scrollTop).toBe(134);
  });
});

function scopesWith(pushTimes: ScopePushTimes): HarnessScopes {
  return { platform: 'macos', repository: '/repo', files: [], inlineHooks: [], worktree: { linked: false, unusedLocalFile: null }, localFileGit: null, pushTimes };
}

describe('Push times', () => {
  it('shows the record\'s path without characters a reader cannot see', () => {
    // A folder name can hold a right-to-left override, a zero-width space or a line break.
    const path = '/Users/probe/\u202Egpj.\u200Bstore\nfront/.git/atlas-push-times.tsv';
    renderSection(report, 'checks', null, scopesWith({ status: 'unreadable', path, failure: 'not-a-file', text: null }));
    const shown = screen.getByTestId('checks-push-unreadable').querySelector<HTMLElement>('.font-mono')!;
    expect(shown.textContent).toBe('/Users/probe/gpj.store front/.git/atlas-push-times.tsv');
    expect(shown.title).toBe(shown.textContent);
  });
});
