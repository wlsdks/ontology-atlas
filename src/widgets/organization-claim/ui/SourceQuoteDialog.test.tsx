import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import { DRAWN_CHARS, DRAWN_LINES } from '@/shared/lib/library/drawn-part';
import { SKELETON_DELAY_MS } from '@/shared/lib/render-timing/use-presence';

import koMessages from '../../../../messages/ko.json';
import { SourceQuoteDialog } from './SourceQuoteDialog';

const client = vi.hoisted(() => ({ readSourceUnits: vi.fn() }));
vi.mock('@/shared/lib/library/source-text-client', () => client);
const revealed = vi.hoisted(() => [] as string[]);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => ({
  revealTauriVaultFile: async (_root: string, path: string) => { revealed.push(path); },
}));

function Opener({ source, quote }: { source: string; quote: string }) {
  const [open, setOpen] = useState(false);
  return (
    <IntlProvider locale="ko" messages={koMessages}>
      <button type="button" onClick={() => setOpen(true)}>{source}</button>
      <SourceQuoteDialog open={open} onClose={() => setOpen(false)} rootPath="/acme" source={source} quote={quote} />
    </IntlProvider>
  );
}

describe('SourceQuoteDialog', () => {
  it('opens on the file with the quote marked, reveals it, and Escape gives focus back to the link', async () => {
    client.readSourceUnits.mockResolvedValue({
      units: [
        { anchor: 'l1', kind: 'line', text: '# 회의' },
        { anchor: 'l3', kind: 'line', text: '승인은 10만원을 넘으면' },
        { anchor: 'l4', kind: 'line', text: '보상팀장이 해요.' },
      ],
    });
    render(<Opener source="sources/2026-11-10-lead.md" quote="10만원을 넘으면 보상팀장이" />);
    const link = screen.getByRole('button', { name: 'sources/2026-11-10-lead.md' });
    link.focus();
    fireEvent.click(link);

    const dialog = await screen.findByRole('dialog', { name: '2026-11-10-lead.md' });
    await waitFor(() => expect(dialog.querySelectorAll('mark')).toHaveLength(2));
    expect([...dialog.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual(['10만원을 넘으면', '보상팀장이']);
    fireEvent.click(screen.getByTestId('organization-source-quote-reveal'));
    expect(revealed).toEqual(['sources/2026-11-10-lead.md']);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(link).toHaveFocus();
  });

  it.each([
    ['a PDF', 'scan.pdf', { format: 'pdf' }, koMessages.organization.sourceQuote.noTextPdf],
    ['a kind of file Atlas has no reader for', 'photo.xyz', { format: 'binary' }, koMessages.organization.sourceQuote.noText],
    ['an empty file', 'empty.md', { format: 'text' }, koMessages.library.source.outline.empty],
    ['a file whose reading ended before any text', 'plan.docx', { format: 'docx', stopped: true }, koMessages.organization.sourceQuote.partRead],
  ])('says why there is no text to show for %s, beside the reveal', async (_what, name, read, sentence) => {
    client.readSourceUnits.mockResolvedValue({ units: [], stopped: false, ...read });
    render(<Opener source={`sources/${name}`} quote="anything" />);
    fireEvent.click(screen.getByRole('button', { name: `sources/${name}` }));
    const dialog = await screen.findByRole('dialog', { name });
    expect(await screen.findByRole('status')).toHaveTextContent(sentence);
    expect(dialog.querySelector('[data-testid="organization-source-quote-reveal"]')).not.toBeNull();
    expect(dialog.querySelector('[data-testid="organization-source-quote-text"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says a file is being read while a long read lasts, and nothing for a short one', async () => {
    vi.useFakeTimers();
    try {
      let land = (_read: unknown) => {};
      client.readSourceUnits.mockImplementation(() => new Promise((resolve) => { land = resolve; }));
      render(<Opener source="sources/log.txt" quote="" />);
      fireEvent.click(screen.getByRole('button', { name: 'sources/log.txt' }));
      expect(screen.queryByRole('status')).toBeNull();
      act(() => { vi.advanceTimersByTime(SKELETON_DELAY_MS); });
      expect(screen.getByRole('status')).toHaveTextContent(koMessages.library.source.passage.reading);
      await act(async () => land({ units: [{ anchor: 'l1', kind: 'line', text: '첫 줄' }], format: 'text', stopped: false }));
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.getByTestId('organization-source-quote-text')).toHaveTextContent('첫 줄');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says why a file could not be read', async () => {
    client.readSourceUnits.mockRejectedValue('source-damaged: no central directory');
    render(<Opener source="sources/plan.docx" quote="anything" />);
    fireEvent.click(screen.getByRole('button', { name: 'sources/plan.docx' }));
    expect((await screen.findByRole('status')).textContent).toBe(koMessages.failures['source-damaged']);
    cleanup();
    client.readSourceUnits.mockRejectedValue('No such file or directory (os error 2)');
    render(<Opener source="sources/gone.md" quote="anything" />);
    fireEvent.click(screen.getByRole('button', { name: 'sources/gone.md' }));
    expect((await screen.findByRole('status')).textContent).toBe(koMessages.library.source.passage.unreadableUnknown);
  });

  describe('a quote that is not in the text Atlas read', () => {
    const LONG = Array.from({ length: 2_000 }, (_, index) => `${index}번째 줄`);
    const missingOn = async (texts: string[], quote: string, read: { format?: string; stopped?: boolean } = {}) => {
      client.readSourceUnits.mockResolvedValue({ units: texts.map((text, index) => ({ anchor: `l${index + 1}`, kind: 'line', text })), format: 'text', stopped: false, ...read });
      render(<Opener source="sources/log.txt" quote={quote} />);
      fireEvent.click(screen.getByRole('button', { name: 'sources/log.txt' }));
      await screen.findByTestId('organization-source-quote-text');
      return screen.queryByTestId('organization-source-quote-missing');
    };

    it('is said first, above the line that only part of a long file is shown', async () => {
      const missing = await missingOn(LONG, '보상팀장이 승인해요');
      expect(missing).toHaveTextContent(koMessages.organization.sourceQuote.missing);
      expect(missing!.compareDocumentPosition(screen.getByTestId('organization-source-quote-part'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('is said only of the part read when Atlas could not read the whole file', async () => {
      const missing = await missingOn(['첫 줄'], '보상팀장이 승인해요', { format: 'docx', stopped: true });
      expect(missing).toHaveTextContent(koMessages.organization.sourceQuote.missingInPart);
      expect(missing).not.toHaveTextContent(koMessages.organization.sourceQuote.missing);
    });

    it.each([
      ['the quote is there', LONG, '7번째 줄', {}],
      ['the quote differs only by its spaces', ['승인은 10만 원을', '넘으면 해요.'], '10만원을넘으면', {}],
      ['no quote was given', LONG, ' ', {}],
    ])('is not said when %s', async (_when, texts, quote, read) => {
      expect(await missingOn(texts, quote, read)).toBeNull();
    });
  });

  describe('a source with more text than the dialog draws', () => {
    const QUOTE = '보상팀장이 승인해요';
    /** What the dialog shows of `units`, once the read has landed. */
    const openOn = async (units: Array<{ text: string }>, quote = QUOTE, read: { stopped?: boolean } = {}) => {
      client.readSourceUnits.mockResolvedValue({ units: units.map((unit, index) => ({ anchor: `l${index + 1}`, kind: 'line', ...unit })), ...read });
      render(<Opener source="sources/log.txt" quote={quote} />);
      fireEvent.click(screen.getByRole('button', { name: 'sources/log.txt' }));
      const text = await screen.findByTestId('organization-source-quote-text');
      return { text, drawn: text.textContent!, part: screen.queryByTestId('organization-source-quote-part')?.textContent ?? null };
    };

    it.each([
      ['start', 0],
      ['middle', 1_000_000],
      ['end', 2_000_000],
    ])('draws a bounded stretch of one endless line around a quote at its %s, and says how much', async (_where, before) => {
      const line = `${'가'.repeat(before)}${QUOTE}${'나'.repeat(2_000_000 - before)}`;
      const { text, drawn, part } = await openOn([{ text: line }]);
      expect(drawn.length).toBeLessThanOrEqual(DRAWN_CHARS + 2);
      expect(text.querySelector('mark')).toHaveTextContent(QUOTE);
      const [above, below] = drawn.split(QUOTE);
      if (before > 0) expect(above).toMatch(/^…가{20000,}$/);
      if (before < 2_000_000) expect(below).toMatch(/^나{20000,}…$/);
      expect(part).toContain('2,000,010자');
      expect(part).toContain(`${(drawn.match(/[^…]/g) ?? []).length.toLocaleString('ko')}자`);
    });

    it('says a file of many lines is cut, around the quote or, without one, at its start', async () => {
      const units = Array.from({ length: 5_000 }, (_, index) => ({ text: index === 4_000 ? QUOTE : `${index}번째 줄` }));
      const around = await openOn(units);
      expect(around.text.childElementCount).toBeLessThanOrEqual(DRAWN_LINES);
      expect(around.drawn).toContain('3999번째 줄');
      expect(around.part).toContain('인용한 부분');
      cleanup();
      const start = await openOn(units, '');
      expect(start.drawn).toContain('0번째 줄');
      expect(start.part).toContain('앞부분');
    });

    it('says when Atlas could read only part of the file, and nothing when all of it is shown', async () => {
      const units = [{ text: '첫 줄' }, { text: QUOTE }];
      expect((await openOn(units, QUOTE, { stopped: true })).part).toBe(koMessages.organization.sourceQuote.partRead);
      cleanup();
      expect((await openOn(units)).part).toBeNull();
    });
  });

  it('drops the text of a source that is no longer the one open', async () => {
    const landed = new Map<string, () => void>();
    client.readSourceUnits.mockImplementation((_root: string, path: string) => new Promise((resolve) => {
      landed.set(path, () => resolve({ units: [{ anchor: 'l1', kind: 'line', text: `text of ${path}` }] }));
    }));
    const dialog = (source: string) => (
      <IntlProvider locale="ko" messages={koMessages}>
        <SourceQuoteDialog open onClose={() => {}} rootPath="/acme" source={source} quote="text" />
      </IntlProvider>
    );
    const view = render(dialog('sources/a.md'));
    view.rerender(dialog('sources/b.md'));
    await act(async () => landed.get('sources/b.md')!());
    await act(async () => landed.get('sources/a.md')!());
    expect(screen.getByTestId('organization-source-quote-text')).toHaveTextContent('text of sources/b.md');
  });
});
