import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const FILES = {
  'wiki/workshop.md': ['---', 'title: Workshop notes', 'created_by: human', 'sources: []', 'status: draft', '---', '', '## Summary', '', 'A long document.', ''].join('\n'),
  'sources/notes.txt': 'Workshop source notes.\n',
};

describe('Library home popups', () => {
  it('never raises How to use by itself, even on a first visit, so the home keeps its own press', async () => {
    await openLibrary({ files: { 'sources/notes.txt': 'Workshop source notes.\n' }, address: '/en/library/', firstVisit: true });
    await screen.findByTestId('sources-overview');
    // The old self-raise ran in an effect on the home's commit, so one flushed update is enough to see it.
    await act(async () => undefined);
    expect(screen.queryByTestId('library-guide-popover')).toBeNull();
    press(screen.getByTestId('library-guide-open'));
    const guide = await screen.findByTestId('library-guide-popover');

    // With no page yet, step three is the one line saying where the first page will open.
    const read = within(guide).getByTestId('library-stage-read');
    expect([...read.querySelectorAll('p')].map((line) => line.dataset.testid)).toEqual(['library-stage-read-nothing-yet']);
    expect(read).toHaveTextContent('Once the first wiki page is written, open it from here.');

    // Only the lead step's press is strong: step two leads while a source waits.
    expect(within(guide).getByTestId('library-stage-compile')).toHaveAttribute('data-step-state', 'next');
    expect(within(guide).getByTestId('library-stage-compile-button').className.split(' ')).toContain('text-[color:var(--color-text-primary)]');
    expect(within(guide).getByTestId('library-stage-add-files').className.split(' ')).toContain('text-[color:var(--color-text-quaternary)]');
  });

  it('makes the press of the lead step the strong one, whichever step leads', async () => {
    // A page and no source: gathering leads, so Add files is strong and Start with stays muted.
    await openLibrary({ files: { 'wiki/workshop.md': FILES['wiki/workshop.md'] }, address: '/en/library/?tab=wiki' });
    press(await screen.findByTestId('library-guide-open'));
    const guide = await screen.findByTestId('library-guide-popover');
    expect(within(guide).getByTestId('library-stage-gather')).toHaveAttribute('data-step-state', 'next');
    expect(within(guide).getByTestId('library-stage-add-files').className.split(' ')).toContain('text-[color:var(--color-text-primary)]');
    expect(within(guide).getByTestId('library-stage-find-documents').className.split(' ')).toContain('text-[color:var(--color-text-quaternary)]');
    expect(within(guide).getByTestId('library-stage-start-with').className.split(' ')).toContain('text-[color:var(--color-text-quaternary)]');
  });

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
