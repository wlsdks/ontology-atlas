import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../../../messages/en.json';
import type { LibrarySourceRow } from '@/entities/docs-vault';

import { DeskReport } from './DeskReport';

function row(path: string): LibrarySourceRow {
  return { path, name: path.split('/').pop()!, format: 'md', bytes: 10, mtime: 1, state: 'compiled', citedBy: [] };
}

function renderReport(text: string, paths: readonly string[], shown?: string) {
  const onOpenSource = vi.fn();
  const onOpenPage = vi.fn();
  render(<IntlProvider locale="en" messages={en}>
    <DeskReport report={{ question: 'Where is it written?', searchId: 1, listingVersion: 'v', vaultScope: 'folder', text, shown,
      coverage: 'Wiki 1/1', limits: '', generatedAt: '2026-11-20T09:00:00Z' }}
    coverageCompact="" coverageInfo={null} vaultRoot={null} sources={paths.map(row)} pageTitles={new Map([['wiki/refunds', 'Refund rules']])} onOpenPage={onOpenPage} dockOpen={false} reducedMotion
    onOpenSource={onOpenSource} onFileReport={null} filingReport={false} fileReportNote={null} />
  </IntlProvider>);
  return { report: screen.getByTestId('question-desk-report-markdown'), onOpenSource, onOpenPage };
}

describe('Question desk report: what the agent wrote never runs as markup', () => {
  it('drops raw HTML instead of rendering it as elements or as text', () => {
    const { report } = renderReport([
      'Before <iframe src="https://example.com/frame"></iframe> and <b onclick="alert(1)">bold</b> after.',
      '',
      '<script>alert(1)</script>',
      '',
      '<iframe src="https://example.com/block"></iframe>',
    ].join('\n'), ['sources/plan.md']);
    expect(report.querySelector('iframe, script, b, [onclick]')).toBeNull();
    expect(report.textContent).not.toMatch(/<|onclick|alert|example\.com/u);
    expect(report).toHaveTextContent('Before and bold after.');
  });

  it('draws what may be a secret masked', () => {
    const { report } = renderReport('TOKEN=abc123', [], 'TOKEN=••••');
    expect(report).toHaveTextContent('TOKEN=••••');
  });

  it('links a wiki page by its title, and leaves a page the folder lacks as written', () => {
    const { report, onOpenPage } = renderReport('See [[wiki/refunds]] and [[wiki/gone]].', []);
    expect(report).toHaveTextContent('See Refund rules and wiki/gone.');
    fireEvent.click(screen.getByRole('button', { name: 'Refund rules' }));
    expect(onOpenPage).toHaveBeenCalledWith('wiki/refunds');
  });

  it('keeps an address with a second # whole and inert', () => {
    const { report } = renderReport('Twice [[src:sources/plan.md#l5#l9]].', ['sources/plan.md']);
    const cited = report.querySelector('[data-citation-address]')!;
    expect(cited).toHaveAttribute('data-citation-address', 'sources/plan.md#l5#l9');
    expect(cited.tagName).toBe('SPAN');
  });
});
