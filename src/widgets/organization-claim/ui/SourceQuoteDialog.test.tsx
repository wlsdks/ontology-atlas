import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../messages/ko.json';
import { SourceQuoteDialog } from './SourceQuoteDialog';

const files = vi.hoisted(() => new Map<string, string>());
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({
  readTauriVaultBytes: async (_root: string, path: string) => {
    const text = files.get(path);
    if (text === undefined) throw new Error(`missing ${path}`);
    return { bytes: new TextEncoder().encode(text), lastModified: 0 };
  },
}));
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
    files.set('sources/2026-11-10-lead.md', '# 회의\n\n승인은 10만원을 넘으면\n보상팀장이 해요.\n');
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

  it('shows only the name and the reveal for a file it cannot read as text', async () => {
    render(<Opener source="sources/scan.pdf" quote="anything" />);
    fireEvent.click(screen.getByRole('button', { name: 'sources/scan.pdf' }));
    const dialog = await screen.findByRole('dialog', { name: 'scan.pdf' });
    await waitFor(() => expect(dialog.querySelector('[data-testid="organization-source-quote-reveal"]')).not.toBeNull());
    expect(dialog.querySelector('[data-testid="organization-source-quote-text"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
