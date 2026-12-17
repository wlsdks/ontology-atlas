import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const FILES = {
  'wiki/workshop.md': ['---', 'title: Workshop notes', 'created_by: human', 'sources: []', 'status: draft', '---', '', '## Summary', '', 'A long document.', ''].join('\n'),
  'sources/notes.txt': 'Workshop source notes.\n',
};

describe('Library home popups', () => {
  it('returns focus to the door on Escape and on its close button, reopens at once, and an outside press closes it', async () => {
    await openLibrary({ files: FILES, address: '/en/library/?tab=wiki' });
    const row = await screen.findByTestId('library-wiki-wiki/workshop');
    press(row);
    await waitFor(() => expect(row).toHaveAttribute('aria-current', 'page'));
    await screen.findByTestId('library-reading-pane');
    press(screen.getByTestId('library-index-home'));
    await screen.findByTestId('library-question-desk');
    press(screen.getByTestId('library-open-sources'));
    const overview = await screen.findByTestId('sources-overview');

    const door = screen.getByTestId('library-guide-open');
    const guide = () => screen.queryByTestId('library-guide-popover');
    press(door);
    await waitFor(() => expect(guide()).toContainElement(document.activeElement as HTMLElement));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(guide()).toBeNull());
    expect(door).toHaveFocus();

    press(door);
    press(await screen.findByTestId('library-guide-popover-close'));
    await waitFor(() => expect(guide()).toBeNull());
    expect(door).toHaveFocus();

    press(door);
    await screen.findByTestId('library-guide-popover');
    fireEvent.pointerDown(overview);
    fireEvent.mouseDown(overview);
    await waitFor(() => expect(guide()).toBeNull());
  });
});
