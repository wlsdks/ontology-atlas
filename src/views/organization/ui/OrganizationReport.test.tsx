import { fireEvent, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it } from 'vitest';

import type { OrganizationReport as Report } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import enMessages from '../../../../messages/en.json';
import golden from '../../../../src-tauri/crates/organization-documents/tests/fixtures/organization-report.json';
import fixtureOverview from '../../../../tests/e2e/organization/fixture-overview.json';
import { renderInAppRouter } from '../../../../tests/helpers/app-router';
import { relationLabel } from '@/shared/lib/organization/relation-label';
import { OrganizationReport } from './OrganizationReport';
import type { ReportLineTarget } from './ReportSections';

/** The crate's own report for its committed fixture folder, the folder `fixtureOverview` reads. */
const REPORT = golden as Report;
const RELATIONS = enMessages.organization.relations as Record<string, string>;
const labelOf = (says: string) => relationLabel(says, RELATIONS);

/** Every said and seen claim of the same folder: none of their words or files may reach the report. */
const SPOKEN = fixtureOverview.documents.flatMap((document) => document.relations.flatMap((relation) =>
  relation.answers.flatMap((answer) => answer.claims.filter((claim) => claim.basis !== 'written')),
));

const clipboard = { text: '' };

async function renderReport(onOpenLine: (target: ReportLineTarget) => void = () => undefined, report: Report = REPORT) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => { clipboard.text = text; } },
  });
  return renderInAppRouter(
    <IntlProvider locale="en" messages={enMessages}>
      <OrganizationReport
        report={report}
        failed={false}
        readNow={() => undefined}
        relationLabel={labelOf}
        answerLabel={(_says, answer) => answer}
        onOpenLine={onOpenLine}
      />
    </IntlProvider>,
    { address: '/en/organization/' },
  );
}

async function copiedMarkdown(): Promise<string> {
  clipboard.text = '';
  fireEvent.click(screen.getByRole('button', { name: 'Copy the report' }));
  await waitFor(() => expect(clipboard.text).not.toBe(''));
  return clipboard.text;
}

const section = (name: string) => within(screen.getByRole('region', { name: new RegExp(`^${name}`) }));
const normalized = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('what the report a person hands over leaves out', () => {
  it('reads a fact whose name the report withheld as the word Fact, on the page and in the copied Markdown', async () => {
    const withheld: Report = { ...REPORT, paperAndPractice: REPORT.paperAndPractice.map((finding) => (finding.says.startsWith('fact:') ? { ...finding, says: 'fact' } : finding)) };
    await renderReport(() => undefined, withheld);
    const lines = section('Where paper and practice differ').getAllByTestId('organization-report-line');
    expect(lines.some((line) => normalized(within(line).getByRole('button').textContent) === 'Refund approvalFact')).toBe(true);
    const markdown = await copiedMarkdown();
    expect(markdown).toContain('### Refund approval · Fact');
    expect(markdown).not.toContain('refunds a month');
  });

  it('carries no spoken words and no spoken claim\'s file, on the page or in the copied Markdown', async () => {
    await renderReport();
    const page = document.body.textContent ?? '';
    const markdown = await copiedMarkdown();
    expect(SPOKEN.length).toBeGreaterThan(0);
    for (const claim of SPOKEN) {
      expect(page).not.toContain(claim.quote);
      expect(markdown).not.toContain(claim.quote);
      const file = claim.source.split('/').pop()!;
      expect(page).not.toContain(file);
      expect(markdown).not.toContain(file);
    }
  });

  it('puts the withheld words in place of an answer that is the speaker\'s own, and leaves out a file a spoken claim also cites', async () => {
    const [first, ...rest] = REPORT.paperAndPractice;
    const withheld: Report = {
      ...REPORT,
      paperAndPractice: [{
        ...first,
        paper: first.paper.map((side) => ({ ...side, written: side.written.map((written) => ({ ...written, source: null })) })),
        practice: first.practice.map((side) => ({ ...side, answer: null })),
      }, ...rest],
    };
    await renderReport(() => undefined, withheld);
    const line = within(section('Where paper and practice differ').getAllByTestId('organization-report-line')[0]);
    const practice = within(line.getByTestId('organization-report-practice'));
    expect(practice.getByTestId('organization-report-answer').textContent).toBe("An answer in the speaker's own words, not repeated here");
    expect(practice.getByTestId('organization-report-heard').textContent).toBe('Said 1 time, latest 2026-11-12');
    const quote = line.getByTestId('organization-report-quote');
    expect(normalized(quote.textContent)).toBe('A refund above the threshold is approved by the claims team lead.2025-06-01');
    const markdown = await copiedMarkdown();
    expect(markdown).toContain("**Practice** · _An answer in the speaker's own words, not repeated here_\n\n- Said 1 time, latest 2026-11-12");
    expect(markdown).toContain('> A refund above the threshold is approved by the claims team lead.\n>\n> 2025-06-01\n');
  });
});
