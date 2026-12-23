import { act, cleanup, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { monitorSearch, type MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import { renderScreenInRouter } from '@/tests/helpers/app-router';

import { useKeptTab } from './use-kept-tab';

function Shown({ search, vault = '/work/shop' }: { search: MonitorSearch; vault?: string }) {
  return <output>{useKeptTab(search, vault).view ?? 'sessions'}</output>;
}

/** Comes to Monitor at `query`, as a menu press or Back does: the page mounts anew. */
async function arrive(query: string, vault?: string) {
  cleanup();
  window.history.replaceState(null, '', `/en/work-status/${query}`);
  return renderScreenInRouter<MonitorSearch>(search => <Shown search={search} vault={vault} />, { validateSearch: monitorSearch });
}
const MENU = '?focus=main';
const tab = () => screen.getByRole('status').textContent;

describe('the tab Monitor was left on', () => {
  beforeEach(() => clearArrivalMemory());

  it('is the one the menu opens, and the address says so', async () => {
    await arrive(MENU);
    expect(tab()).toBe('sessions');
    await arrive('?view=resources');
    await arrive(MENU);
    expect(tab()).toBe('resources');
    expect(new URLSearchParams(window.location.search).get('view')).toBe('resources');
    await arrive(MENU, '/work/other');
    expect(tab()).toBe('sessions');
  });

  it('is not opened by a door that means Sessions, nor by an address that names a tab or a session', async () => {
    for (const [query, expected] of [['', 'sessions'], ['?view=worktrees&focus=main', 'worktrees'], ['?session=k3&focus=main', 'sessions']] as const) {
      await arrive('?view=resources');
      await arrive(query);
      expect(tab()).toBe(expected);
    }
  });

  it('stays on show when the menu is pressed on Monitor itself', async () => {
    const { router } = await arrive('');
    await act(() => router.navigate({ to: '.', search: { view: 'worktrees' } } as never));
    await act(() => router.navigate({ to: '.', search: { focus: 'main' } } as never));
    expect(tab()).toBe('worktrees');
    expect(new URLSearchParams(window.location.search).get('view')).toBe('worktrees');
  });

  it('lets the person go back to Sessions, and keeps that', async () => {
    await arrive('?view=resources');
    const { router } = await arrive(MENU);
    await act(() => router.navigate({ to: '.', search: {} } as never));
    expect(tab()).toBe('sessions');
    await arrive(MENU);
    expect(tab()).toBe('sessions');
  });
});
