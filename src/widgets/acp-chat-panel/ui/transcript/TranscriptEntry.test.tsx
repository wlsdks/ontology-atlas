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

const userLine = () => screen.getByText((_content, element) => element?.getAttribute('data-acp-entry') === 'user');

describe('a request of a run in the conversation', () => {
  it('reads as its one line, the instruction it sent there on demand', () => {
    renderRequest('the whole instruction', 'en', 'Map the rest of the code · request 2');
    expect(userLine()).toHaveTextContent('Map the rest of the code · request 2');
    expect(screen.queryByText('the whole instruction')).toBeNull();
    fireEvent.click(screen.getByTestId('acp-chat-request-full'));
    // The one quiet action opens exactly what was sent, its short line included.
    expect(within(screen.getByTestId('acp-chat-request-dialog')).getByText('Ontology Atlas: `Map the rest of the code · request 2`\n\nthe whole instruction', { normalizer: (text) => text })).toBeInTheDocument();
  });

  it('shows Organization\'s one line for its request and keeps the sent text byte for byte', () => {
    const sent = 'Read the new sources in this organization folder.\n\n```data\nsources/2026-11-25-standup.md\n```\n';
    renderRequest(sent, 'ko', '새 자료 1개 읽기');
    expect(userLine()).toHaveTextContent(/^새 자료 1개 읽기$/);
    fireEvent.click(screen.getByText('보낸 내용 보기'));
    expect(within(screen.getByTestId('acp-chat-request-dialog')).getByText((_content, element) => element?.tagName === 'P' && element.textContent === `Ontology Atlas: \`새 자료 1개 읽기\`\n\n${sent}`)).toBeInTheDocument();
  });

  it('opens a brief the person started in the same dialog, under its readable first sentence', () => {
    renderRequest('Look at this relation.\nScope: capabilities/a');
    expect(userLine()).toHaveTextContent(/^Look at this relation\.$/);
    fireEvent.click(screen.getByTestId('acp-chat-request-full'));
    expect(screen.getByTestId('acp-chat-request-dialog')).toHaveTextContent('Scope: capabilities/a');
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
    expect(screen.queryByTestId('acp-chat-request-full')).toBeNull();
  });
});

describe('an answer that stands in the reader', () => {
  const REPORT = '## Answer\n\nRefunds wait for the warehouse. [[src:sources/a.md#p6]]\n\n## Evidence\n\nA long part.';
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
    expect(screen.getByTestId('acp-chat-answer-place')).toHaveTextContent('The report is open on the left.');
    expect(screen.queryByTestId('acp-chat-answer-door')).toBeNull();
  });

  it('is a door instead where the reader is covered or moved on', () => {
    const onOpen = vi.fn();
    show(onOpen);
    fireEvent.click(screen.getByRole('button', { name: 'See the report' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('acp-chat-answer-place')).toBeNull();
  });
});

describe('a change Atlas refused because the agent did not describe it', () => {
  it.each([
    ['ko', '에이전트가 무엇을 바꾸려는지 알려 주지 않아서 Atlas가 변경 요청을 막았어요. 이 요청으로 바뀐 내용은 없어요. 에이전트에게 다시 해 달라고 말해 주세요.'],
    ['en', 'Atlas refused a change because the agent did not say what it would change. That request changed nothing. Ask the agent to try the change again.'],
  ] as const)('says in %s what happened, that nothing changed, and what to do', (locale, words) => {
    const { container } = render(
      <IntlProvider locale={locale} messages={CATALOGUES[locale]}>
        <TranscriptEntry event={{ kind: 'notice', id: 'n-1', text: 'unstated-change' }} markdownComponents={{}} live={false} awaiting={false} declined={false} />
      </IntlProvider>,
    );
    expect(container.textContent).toBe(words);
  });
});
