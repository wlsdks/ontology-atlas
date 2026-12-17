import { openMixed, prepareSummary, press } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const DIALOGS = [
  ['briefing-coverage', 'briefing-coverage-dialog', 'Close coverage'],
  ['briefing-settings', 'briefing-settings-dialog', 'Close settings'],
] as const;

async function closeByEscape(dialogId: string) {
  const name = screen.getByTestId(dialogId).getAttribute('aria-label');
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(name ? screen.queryByRole('dialog', { name }) : screen.queryByTestId(dialogId)).toBeNull());
}

describe('Changes page dialogs', () => {
  it.each(DIALOGS)('returns pointer-opened %s to its opener', async (triggerId, dialogId) => {
    const page = await openMixed();
    screen.getAllByRole('button', { name: 'Refresh' })[0].focus();
    const trigger = screen.getByTestId(triggerId);
    // A pointer press whose mousedown is prevented leaves focus where it was.
    fireEvent.click(trigger);
    await waitFor(() => expect(screen.getByTestId(dialogId)).toBeVisible());
    await closeByEscape(dialogId);
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(0);
  });

  it.each(DIALOGS)('keeps %s in focus when the explanation finishes', async (triggerId, dialogId, closeName) => {
    const page = await openMixed();
    const plan = await prepareSummary();
    page.bridge.probe.hold = true;
    press(within(plan).getByRole('button', { name: 'Create period summary' }));
    await waitFor(() => expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1));
    const trigger = screen.getByTestId(triggerId);
    press(trigger);
    const dialog = await screen.findByTestId(dialogId);
    const close = within(dialog).getByRole('button', { name: closeName });
    await waitFor(() => expect(close).toHaveFocus());
    page.bridge.probe.release();
    await waitFor(() => expect(screen.getAllByTestId('briefing-theme')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
    expect(screen.getByTestId(dialogId)).toBeVisible();
    expect(within(screen.getByTestId(dialogId)).getByRole('button', { name: closeName })).toHaveFocus();
    await closeByEscape(dialogId);
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1);
  });
});
