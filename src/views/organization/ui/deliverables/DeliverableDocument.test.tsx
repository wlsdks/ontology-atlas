import { fireEvent, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { Deliverable, OverviewClaim } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import koMessages from '../../../../../messages/ko.json';
import weekly from '../../../../../src-tauri/crates/organization-documents/tests/fixtures/deliverable-2026-11-25-weekly.json';
import { renderInAppRouter } from '../../../../../tests/helpers/app-router';
import { DeliverableDocument, type LineAddress } from './DeliverableDocument';
import { DeliverableLinePanel } from './DeliverableLinePanel';

/** The crate's own answer for its fixture folder's weekly update: every kind of line it judges. */
const WEEKLY = weekly as Deliverable;
const CLAIM: OverviewClaim = {
  basis: 'seen', by: null, when: '2026-11-17', since: null, until: null, ruledOut: null,
  source: 'sources/2026-11-17-shadowing.md', quote: 'The refund took nine days.', quoteChecked: true,
};

describe('a deliverable as it reads', () => {
  it("flags a heading or the title that carries a speaker's words, on the heading itself", async () => {
    const heldHeading = { ...WEEKLY, titleCarriesSpeakerWords: true, sections: WEEKLY.sections.map((section, index) => ({ ...section, carriesSpeakerWords: index === 1 })) };
    await renderInAppRouter(
      <IntlProvider locale="ko" messages={koMessages}>
        <DeliverableDocument deliverable={heldHeading} selectedLine={null} onSelectLine={() => undefined} actions={null} />
      </IntlProvider>,
      { address: '/ko/deliverables/' },
    );
    expect(screen.getByTestId('deliverable-title').getAttribute('data-flagged')).toBe('true');
    const headings = screen.getAllByTestId('deliverable-heading');
    expect(headings.map((heading) => heading.getAttribute('data-flagged'))).toEqual(WEEKLY.sections.map((_, index) => (index === 1 ? 'true' : null)));
    expect(screen.getAllByTestId('deliverable-heading-speaker').map((flag) => flag.textContent)).toEqual(['말한 사람의 말이 들어 있어요', '말한 사람의 말이 들어 있어요']);
  });

  it('draws each line with its mark in the margin, a flag under a flagged line, the counts of the marks that occur, and presses a line', async () => {
    const pressed = vi.fn<(address: LineAddress) => void>();
    await renderInAppRouter(
      <IntlProvider locale="ko" messages={koMessages}>
        <DeliverableDocument deliverable={WEEKLY} selectedLine={null} onSelectLine={pressed} actions={null} />
      </IntlProvider>,
      { address: '/ko/deliverables/' },
    );
    const lines = screen.getAllByTestId('deliverable-line');
    const all = WEEKLY.sections.flatMap((section) => section.lines);
    const citing = all.filter((line) => line.mark !== null || line.cites.length > 0);
    expect(lines.map((line) => line.getAttribute('data-mark'))).toEqual(citing.map((line) => line.mark ?? 'none'));
    // A line with no mark and no citation has nothing to show when pressed: it is text, not a button.
    const plain = screen.getAllByTestId('deliverable-line-plain');
    expect(plain.map((line) => line.textContent)).toEqual(all.filter((line) => line.mark === null && line.cites.length === 0).map((line) => line.text));
    for (const line of plain) {
      expect(within(line).queryByRole('img')).toBeNull();
      expect(within(line).queryByRole('button')).toBeNull();
    }

    const unsupported = lines.find((line) => line.textContent?.startsWith('We pay around 450'))!;
    expect(within(unsupported).getByRole('img', { name: '근거 없음 · 폴더에 없는 숫자나 말한 사람의 말' })).toBeTruthy();
    expect(within(unsupported).getByTestId('deliverable-line-numbers').textContent).toBe('폴더에 없는 숫자: 450');
    expect(within(unsupported).getByTestId('deliverable-line-speaker').textContent).toBe('말한 사람의 말이 들어 있어요');

    const counts = within(screen.getByTestId('deliverable-counts')).getAllByRole('listitem');
    expect(counts.map((item) => [item.getAttribute('data-mark'), item.lastElementChild?.textContent])).toEqual(
      ['unsupported', 'unknown', 'unsettled', 'said', 'seen', 'paper'].map((mark) => [mark, String(WEEKLY.counts[mark as keyof Deliverable['counts']])]),
    );

    fireEvent.click(unsupported);
    expect(pressed).toHaveBeenCalledWith({ section: 1, line: 3 });
  });

  it('shows what a pressed line rests on, with a way into Organization and the line that ruling changes the mark', async () => {
    const line = WEEKLY.sections[0]!.lines[3]!;
    await renderInAppRouter(
      <IntlProvider locale="ko" messages={koMessages}>
        <DeliverableLinePanel
          line={line}
          placeLabel={(cite) => `${cite.title} · ${cite.says}`}
          claimsBehind={(_cite, answer) => (answer.answer === '9 days' ? [CLAIM, { ...CLAIM, quote: 'Paid on the ninth day.' }] : [])}
          onClose={() => undefined}
        />
      </IntlProvider>,
      { address: '/ko/deliverables/' },
    );
    const cite = screen.getByTestId('deliverable-cite');
    expect(cite.getAttribute('data-state')).toBe('unsettled');
    expect(within(cite).getAllByTestId('deliverable-cite-answer').map((answer) => answer.firstChild?.textContent)).toEqual(['2 days', '9 days']);
    expect(within(cite).getByTestId('deliverable-cite-unsettled').textContent).toBe('조직에서 정하면 이 표시가 바뀌어요');
    const open = within(cite).getByTestId('deliverable-cite-open');
    expect(open.textContent).toBe('조직에서 보기');
    expect(open.getAttribute('href')).toBe('/ko/organization/?view=list&document=organization%2Fwork%2Frefund-approval&says=takes');
    // The quoted words are one press away: each source behind an answer opens with its quote marked.
    const sources = within(cite).getAllByTestId('deliverable-cite-source');
    expect(sources.map((source) => source.textContent)).toEqual(['2026-11-17-shadowing.md']);
    fireEvent.click(sources[0]!);
    expect((await screen.findByTestId('organization-source-quote-title')).textContent).toBe('2026-11-17-shadowing.md');
  });
});
