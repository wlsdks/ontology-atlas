import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { HarnessImproveLoad } from '@/entities/harness-improve';
import type { HarnessImproveKeptRow, HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';

import enMessages from '../../../../messages/en.json';

import { HarnessImproveLine } from './HarnessImproveLine';

const NOW = Date.UTC(2026, 11, 11, 12);
const mocks = vi.hoisted(() => ({ load: { status: 'unavailable' } as HarnessImproveLoad, roots: [] as Array<string | null> }));

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@/entities/harness-improve', () => ({
  useHarnessImprove: (root: string | null) => {
    mocks.roots.push(root);
    return { load: mocks.load, actions: {} };
  },
}));

function keptRow(keepId: string, watching: number | null): HarnessImproveKeptRow {
  return { keepId, atMs: NOW - 86_400_000, kind: 'longCall', file: 'atlas-long-call.md', before: 1, after: null, watching, verdict: null, edited: false };
}

function ready(kept: HarnessImproveKeptRow[], checkedAtMs: number | null): HarnessImproveLoad {
  const state = { status: { kind: 'checked', done: 0, total: 0, checkedAtMs }, kept } as unknown as HarnessImproveState;
  return { status: 'ready', state };
}

function renderLine() {
  return render(
    <IntlProvider locale="en" messages={enMessages} now={new Date(NOW)} timeZone="UTC">
      <HarnessImproveLine sourceRoot="/repos/atlas" />
    </IntlProvider>,
  );
}

describe('HarnessImproveLine', () => {
  beforeEach(() => {
    mocks.roots = [];
  });

  it('counts kept and watched changes, says when the check ran, and links to Improve', () => {
    mocks.load = ready([keptRow('a', 4), keptRow('b', null), keptRow('c', 9)], NOW - 2 * 3_600_000);
    renderLine();
    expect(mocks.roots).toContain('/repos/atlas');
    expect(screen.getByTestId('harness-improve-line')).toHaveTextContent('3 kept · 2 watching · checked 2 hours ago');
    const open = screen.getByTestId('harness-improve-line-open');
    expect(open).toHaveTextContent('Open Improve');
    expect(open.getAttribute('href')).toContain('view=improve');
  });

  it('says nothing before a first Keep', () => {
    mocks.load = ready([], NOW - 3_600_000);
    renderLine();
    expect(screen.queryByTestId('harness-improve-line')).toBeNull();
  });

  it('says nothing on the web or while the state is read', () => {
    mocks.load = { status: 'unavailable' };
    const { unmount } = renderLine();
    expect(screen.queryByTestId('harness-improve-line')).toBeNull();
    unmount();
    mocks.load = { status: 'loading' };
    renderLine();
    expect(screen.queryByTestId('harness-improve-line')).toBeNull();
  });
});
