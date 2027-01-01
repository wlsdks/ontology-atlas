import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';

import { useRequestOpenings } from '../../model/mapping-run-history';
import { TranscriptEntry } from './TranscriptEntry';

const CATALOGUES = { en, ko } as const;

function renderRequest(text: string, locale: keyof typeof CATALOGUES = 'en', shown?: string) {
  render(
    <IntlProvider locale={locale} messages={CATALOGUES[locale]}>
      <TranscriptEntry event={{ kind: 'user', id: 'u-1', text, ...(shown ? { shown } : {}) }} markdownComponents={{}} live={false} awaiting={false} declined={false} />
    </IntlProvider>,
  );
}

const userLine = () => screen.getByText((_content, element) => element?.getAttribute('data-talk-entry') === 'user');

describe('a request of a run in the conversation', () => {
  it('reads as its one line, the instruction it sent there on demand', () => {
    renderRequest('the whole instruction', 'en', 'Map the rest of the code · request 2');
    expect(userLine()).toHaveTextContent('Map the rest of the code · request 2');
    expect(screen.queryByText('the whole instruction')).toBeNull();
    fireEvent.click(screen.getByTestId('talk-request-full'));
    // The one quiet action opens exactly what was sent, its short line included.
    expect(within(screen.getByTestId('talk-request-dialog')).getByText('Ontology Atlas: `Map the rest of the code · request 2`\n\nthe whole instruction', { normalizer: (text) => text })).toBeInTheDocument();
  });

  it('shows Organization\'s one line for its request and keeps the sent text byte for byte', () => {
    const sent = 'Read the new sources in this organization folder.\n\n```data\nsources/2026-11-25-standup.md\n```\n';
    renderRequest(sent, 'ko', '새 자료 1개 읽기');
    expect(userLine().querySelector('p')).toHaveTextContent(/^새 자료 1개 읽기$/);
    fireEvent.click(screen.getByText('보낸 내용 보기'));
    expect(within(screen.getByTestId('talk-request-dialog')).getByText((_content, element) => element?.tagName === 'P' && element.textContent === `Ontology Atlas: \`새 자료 1개 읽기\`\n\n${sent}`)).toBeInTheDocument();
  });

  it('opens a brief the person started in the same dialog, under its readable first sentence', () => {
    renderRequest('Look at this relation.\nScope: capabilities/a');
    expect(userLine().querySelector('p')).toHaveTextContent(/^Look at this relation\.$/);
    fireEvent.click(screen.getByTestId('talk-request-full'));
    expect(screen.getByTestId('talk-request-dialog')).toHaveTextContent('Scope: capabilities/a');
  });

  it.each([
    ['a question', 'What does billing do?'],
    ['text that opens as a run request does', '48 of the 120 abilities found in this code are on the map (40%). Map the next part now.'],
  ])('leaves %s the person typed as they wrote it', async (_kind, text) => {
    // With the run request's openings read, as History reads them, it still is not relabelled.
    const openings = renderHook(() => useRequestOpenings(true));
    await waitFor(() => expect(openings.result.current).toHaveLength(8));
    renderRequest(text);
    expect(userLine()).toHaveAttribute('data-user-request', 'typed');
    expect(userLine()).toHaveTextContent(text);
    expect(screen.queryByTestId('talk-request-full')).toBeNull();
  });
});

describe('an answer that stands in the reader', () => {
  const REPORT = '## Answer\n\nRefunds wait for the warehouse. [[src:sources/a.md#p6]]\n\n## Evidence\n\nA long part.';
  it('shows what may be a secret masked until it is pressed, folded or not', () => {
    const event = { kind: 'agent', id: 'a-1', text: 'TOKEN=abc123', shown: 'TOKEN=••••' } as const;
    for (const fold of [undefined, { request: 'q', inReader: 'report', onOpen: null } as const]) {
      const { container, unmount } = render(
        <IntlProvider locale="en" messages={en}>
          <TranscriptEntry event={event} markdownComponents={{}} live={false} awaiting={false} declined={false} fold={fold} />
        </IntlProvider>,
      );
      expect(container.textContent).toContain('TOKEN=••••');
      expect(container.textContent).not.toContain('abc123');
      fireEvent.click(screen.getByRole('button', { name: 'Show original' }));
      expect(container.textContent).toContain('TOKEN=abc123');
      unmount();
    }
  });

  const show = (onOpen: (() => void) | null, streaming = false) => render(
    <IntlProvider locale="en" messages={en}>
      <TranscriptEntry
        event={{ kind: 'agent', id: 'a-1', text: REPORT }} markdownComponents={{}} live={false} awaiting={false} declined={false} streaming={streaming}
        fold={{ request: 'q', inReader: 'report', onOpen }}
      />
    </IntlProvider>,
  );

  it('is its first sentence and where the rest is', () => {
    const { container } = show(null);
    expect(container).toHaveTextContent('Refunds wait for the warehouse.a, page 6');
    expect(screen.queryByText(/A long part/)).toBeNull();
    expect(screen.getByTestId('talk-answer-place')).toHaveTextContent('The report is open on the left.');
    expect(screen.queryByTestId('talk-answer-door')).toBeNull();
  });

  it('is a door instead where the reader is covered or moved on', () => {
    const onOpen = vi.fn();
    show(onOpen);
    fireEvent.click(screen.getByRole('button', { name: 'See the report' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('talk-answer-place')).toBeNull();
  });
});
