import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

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

  it('shows only the name and the reveal for a file with no text here', async () => {
    client.readSourceUnits.mockResolvedValue({ units: [] });
    render(<Opener source="sources/scan.pdf" quote="anything" />);
    fireEvent.click(screen.getByRole('button', { name: 'sources/scan.pdf' }));
    const dialog = await screen.findByRole('dialog', { name: 'scan.pdf' });
    await waitFor(() => expect(dialog.querySelector('[data-testid="organization-source-quote-reveal"]')).not.toBeNull());
    expect(dialog.querySelector('[data-testid="organization-source-quote-text"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says why a file could not be read', async () => {
    client.readSourceUnits.mockRejectedValue('source-damaged: no central directory');
    render(<Opener source="sources/plan.docx" quote="anything" />);
    fireEvent.click(screen.getByRole('button', { name: 'sources/plan.docx' }));
    expect((await screen.findByTestId('organization-source-quote-failed')).textContent).toBe(koMessages.nativeErrors['source-damaged']);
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
