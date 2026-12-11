import { fireEvent, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { OrganizationReport as Report } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import enMessages from '../../../../messages/en.json';
import golden from '../../../../src-tauri/crates/organization-documents/tests/fixtures/organization-report.json';
import fixtureOverview from '../../../../tests/e2e/organization/fixture-overview.json';
import { renderInAppRouter } from '../../../../tests/helpers/app-router';
import { relationLabel } from '@/shared/lib/organization/relation-label';
import { todayStamp } from '../model/use-organization-overview';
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

describe('the report drawn from the crate\'s answer', () => {
  it('reads as the document a person hands over: title, basis, sections in order with their counts, and what it left out', async () => {
    await renderReport();
    expect(screen.getByRole('heading', { level: 2, name: `Organization findings · ${todayStamp()}` })).toBeTruthy();
    expect(screen.getByTestId('organization-report-basis').textContent).toBe('Based on 3 sources and 39 claims, 2025-06-01 to 2026-11-20');
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => normalized(heading.textContent))).toEqual([
      'Where paper and practice differ6',
      'Where there is more than one answer1',
      'Held by no one2',
      'Not known yet1',
      'Promises past due1',
    ]);

    // Paper on the left, practice on the right: the manual's own words against a counted account.
    const threshold = within(section('Where paper and practice differ').getAllByTestId('organization-report-line')[0]);
    expect(normalized(threshold.getByRole('button').textContent)).toBe('Refund thresholdWho decides');
    const paper = within(threshold.getByTestId('organization-report-paper'));
    expect(paper.getByText('Paper')).toBeTruthy();
    expect(paper.getByTestId('organization-report-answer').textContent).toBe('Claims team lead');
    expect(paper.getByTestId('organization-report-quote').textContent).toContain('A refund above the threshold is approved by the claims team lead.');
    expect(paper.getByTestId('organization-report-quote').textContent).toContain('2025-06-01-claims-manual.md');
    const practice = within(threshold.getByTestId('organization-report-practice'));
    expect(practice.getByTestId('organization-report-answer').textContent).toBe('Finance lead');
    expect(practice.getByTestId('organization-report-heard').textContent).toBe('Said 1 time, latest 2026-11-12');
    expect(practice.queryByTestId('organization-report-quote')).toBeNull();

    const late = section('Promises past due').getByTestId('organization-report-line');
    expect(normalized(late.textContent)).toBe('Ledger accessFinance leadDue 2026-11-187 days late');

    const leftOut = within(screen.getByTestId('organization-report-left-out'));
    expect(leftOut.getByRole('heading', { name: 'What this report leaves out' })).toBeTruthy();
    // A kind with nothing left out is not listed: the golden folder holds no reading of its own.
    expect(leftOut.getAllByTestId('organization-report-left-out-row').map((row) => row.lastElementChild?.textContent)).toEqual([
      '8 spoken or seen claims, counted and dated only',
      '1 stance known only secondhand',
      '2 open questions',
    ]);
  });

  it('names a fact by its name, never by fact:, on the page and in the copied Markdown', async () => {
    await renderReport();
    const lines = section('Where paper and practice differ').getAllByTestId('organization-report-line');
    const fact = within(lines.find((line) => line.textContent?.includes('Refund approval') && line.textContent.includes('refunds a month'))!);
    expect(normalized(fact.getByRole('button').textContent)).toBe('Refund approvalrefunds a month');
    expect(fact.getByTestId('organization-report-paper').textContent).toContain('About 300 refunds are paid a month.');
    expect(within(fact.getByTestId('organization-report-practice')).getByTestId('organization-report-answer').textContent).toBe('around 450');
    const markdown = await copiedMarkdown();
    expect(markdown).toContain('### Refund approval · refunds a month');
    expect(document.body.textContent).not.toContain('fact:');
    expect(markdown).not.toContain('fact:');
  });

  it('reads a fact whose name the report withheld as the word Fact, on the page and in the copied Markdown', async () => {
    const withheld: Report = { ...REPORT, paperAndPractice: REPORT.paperAndPractice.map((finding) => (finding.says.startsWith('fact:') ? { ...finding, says: 'fact' } : finding)) };
    await renderReport(() => undefined, withheld);
    const lines = section('Where paper and practice differ').getAllByTestId('organization-report-line');
    expect(lines.some((line) => normalized(within(line).getByRole('button').textContent) === 'Refund approvalFact')).toBe(true);
    const markdown = await copiedMarkdown();
    expect(markdown).toContain('### Refund approval · Fact');
    expect(markdown).not.toContain('refunds a month');
  });

  it('keeps only the panel\'s title and line when nothing is left out', async () => {
    await renderReport(() => undefined, { ...REPORT, leftOut: { spoken: 0, secondhand: 0, openQuestions: 0, readings: 0, measuresWithoutValue: 0 } });
    const leftOut = within(screen.getByTestId('organization-report-left-out'));
    expect(leftOut.getByRole('heading', { name: 'What this report leaves out' })).toBeTruthy();
    expect(leftOut.getByText('Nobody is named as a speaker, and nothing said is quoted.')).toBeTruthy();
    expect(leftOut.queryAllByTestId('organization-report-left-out-row')).toEqual([]);
    expect(leftOut.queryByRole('list')).toBeNull();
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

  it('holds the same lines and the same quotes, in the same order, as the Markdown it copies', async () => {
    await renderReport();
    const markdown = await copiedMarkdown();
    const pageSections = screen.getAllByTestId('organization-report-section');
    const markdownSections = markdown.split('\n## ').slice(1);
    expect(markdownSections.map((part) => part.split('\n')[0])).toEqual(
      pageSections.map((element) => normalized(element.querySelector('h3 span')?.textContent ?? null)),
    );
    pageSections.forEach((element, index) => {
      const lines = markdownSections[index].split('\n').filter((line) => /^(### |- )/.test(line) && !/^- (Said|Seen|\d+ more)/.test(line));
      const pageLines = within(element).getAllByTestId('organization-report-line').map((line) => normalized(line.textContent));
      expect(pageLines).toHaveLength(lines.length);
      lines.forEach((line, lineIndex) => {
        for (const part of line.replace(/^(### |- )/, '').split(/ · | ↔ /)) expect(pageLines[lineIndex]).toContain(part);
      });
    });
    const pageQuotes = screen.getAllByTestId('organization-report-quote').map((quote) => quote.querySelector('p')?.textContent);
    const markdownQuotes = markdown.split('\n').filter((line, index, all) => line.startsWith('> ') && all[index + 1] === '>').map((line) => line.slice(2));
    expect(markdownQuotes).toEqual(pageQuotes);
    expect(markdown.split('\n').filter((line) => /^- (Said|Seen) /.test(line))).toEqual(
      screen.getAllByTestId('organization-report-heard').map((heard) => `- ${heard.textContent}`),
    );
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

  it('opens a line\'s own document at the relation it is about', async () => {
    const onOpenLine = vi.fn();
    await renderReport(onOpenLine);
    fireEvent.click(section('Where paper and practice differ').getAllByRole('button')[0]);
    fireEvent.click(section('Held by no one').getAllByRole('button')[1]);
    expect(onOpenLine.mock.calls).toEqual([
      [{ slug: 'organization/decisions/refund-threshold', relation: 'decided_by', questions: false, line: 'paperAndPractice:0' }],
      [{ slug: 'organization/systems/ledger', relation: 'owned_by', questions: false, line: 'heldByNoOne:1' }],
    ]);
  });
});
