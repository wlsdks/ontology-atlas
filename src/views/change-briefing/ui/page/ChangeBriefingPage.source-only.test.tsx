import { choosePeriod, openChanges, openOriginals, openMixed, press, setAnchor } from '@/tests/helpers/change-briefing-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const NO_FOLDER = { status: 'idle', handle: null, manifest: null } as const;

describe('Changes page without a folder', () => {
  it('reads source history from a chosen repository and keeps its period across a route away', async () => {
    const page = await openChanges({ vault: NO_FOLDER });
    press(await screen.findByRole('button', { name: 'Connect a Git repository' }));
    await openOriginals();
    press(screen.getByTestId('briefing-source-browser'));
    await screen.findByTestId('briefing-ready');
    expect(screen.queryByRole('combobox', { name: 'Project' })).toBeNull();
    await choosePeriod('Month');
    setAnchor('2026-10-25');
    press(screen.getByTestId('briefing-settings'));
    expect((await screen.findByRole('link', { name: 'Choose model' })).getAttribute('href')).toContain('tab=models');
    await page.leaveAndReturn();
    await openOriginals();
    expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('Month');
    expect(screen.getByTestId('briefing-range')).toHaveTextContent('October 2026');
    press(await screen.findByTestId('briefing-group-unmapped'));
    press(screen.getByRole('radio', { name: 'Commits' }));
    press(await screen.findByRole('button', { name: /author claim: changed checkout; not independently verified/ }));
    await waitFor(() => expect([...document.querySelectorAll('pre')].some(pre => pre.textContent?.includes('Why: keep the return action visible.'))).toBe(true));
    expect(page.bridge.probe.calls.some(call => call.command === 'git_source_briefing' && call.args.sourcePath === '/source/storefront' && !('vaultPath' in call.args))).toBe(true);
  });

  it('reads a public PR from a source-only entry without opening a folder', async () => {
    const page = await openChanges({ vault: NO_FOLDER, mode: 'empty' });
    press(await screen.findByRole('button', { name: 'Connect a Git repository' }));
    await openOriginals();
    press(await screen.findByRole('button', { name: 'Read GitHub PRs' }));
    expect(await screen.findByRole('button', { name: /Make checkout confirmation clear/ })).toBeVisible();
    const commands = page.bridge.probe.calls.map(call => call.command);
    expect(commands).toContain('git_source_briefing');
    expect(commands).not.toContain('git_change_briefing');
  });

  it('opens code context from a labelled control and returns focus when it closes', async () => {
    await openMixed();
    press(screen.getByTestId('briefing-originals'));
    press(await screen.findByRole('button', { name: /author claim: changed checkout/ }));
    const original = await screen.findByTestId('briefing-original');
    const opener = within(original).getByRole('button', { name: 'Show code changes for the whole period' });
    press(opener);
    expect(screen.getByTestId('briefing-code-heading')).toBeVisible();
    press(screen.getByRole('button', { name: 'Close code changes' }));
    expect(screen.getByTestId('briefing-original')).toBeVisible();
    await waitFor(() => expect(opener).toHaveFocus());
  });
});
