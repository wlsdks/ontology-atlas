import { createHash } from 'node:crypto';

import { openLibrary, press, prompted, type LibraryPage } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

/** The Wiki place, from wherever the Library opened. */
async function openWikiPlace() {
  await waitFor(() => expect(screen.queryByTestId('library-wiki') ?? screen.queryByTestId('library-sources-back') ?? screen.queryByTestId('library-place-wiki')).not.toBeNull());
  const back = screen.queryByTestId('library-sources-back');
  const header = screen.queryByTestId('library-place-wiki');
  if (back) press(back);
  else if (header && header.getAttribute('aria-checked') !== 'true') press(header);
  await screen.findByTestId('library-wiki');
}

const SOURCE_TEXT: Record<string, string> = {
  'sources/merchant-onboarding.html': '<p>onboarding</p>\n',
  'sources/settlement-policy.md': '# Settlement policy\n\nT+2.\n',
};
/** A page's recorded hash: its source's own while the source is in the folder, so no source waits on a write-up. */
const hashOf = (path: string) => (path in SOURCE_TEXT ? createHash('sha256').update(SOURCE_TEXT[path]!).digest('hex') : 'a'.repeat(64));

const draft = (title: string, sources: readonly string[], facts: string, links = '') => [
  '---', `title: ${title}`, 'created_by: agent:claude', 'compiled_at: 2026-09-11T04:00:00Z', 'sources:', ...sources.map((path) => `  - ${path}`),
  'source_hash:', ...sources.map((path) => `  ${path}: ${hashOf(path)}`), 'status: draft', `summary: One sentence about ${title}.`, '---', '',
  '## Summary', '', `What a reader needs before the facts.${links}`, '', '## Facts', '', facts, '', '## Decisions', '',
  `- A decision the source records. [[src:${sources[0]}#p4]]`, '', '## Open questions', '', '- Something the source raises but does not settle.', '', '## Not in sources', '',
].join('\n');

/** No `wiki/_log.md`, so nothing but the app's own check can have produced the list. */
const PLANTED = {
  'project.md': '---\nkind: project\nslug: payments\ntitle: Payments\n---\n\n# Payments\n',
  ...SOURCE_TEXT,
  'wiki/_template.md': '---\ntitle: <the page name>\ncreated_by: agent:claude\ncompiled_at: 2026-01-01T00:00:00Z\nsources:\n  - sources/<file>\nsource_hash:\n  sources/<file>: <sha256>\nstatus: draft\nsummary: <one sentence>\n---\n\n## Summary\n\n<x>\n\n## Facts\n\n- <c> [[src:sources/<file>#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n',
  // Two bullets under `## Facts` with no citation, lines 19 and 20 of this page.
  'wiki/merchant-onboarding.md': draft('Merchant Onboarding', ['sources/merchant-onboarding.html'], '- Onboarding closes in three days.\n- Two reviewers sign off.', ' See [[wiki/refund-timing]].'),
  'wiki/refund-timing.md': draft('Refund Timing', ['sources/refund-policy-2025.md'], '- Refunds settle in five days. [[src:sources/refund-policy-2025.md#p2]]', ' See [[wiki/merchant-onboarding]] and [[wiki/settlement]].'),
  'wiki/settlement.md': draft('Settlement', ['sources/settlement-policy.md'], '- Settlement runs on T+2. [[src:sources/settlement-policy.md#p3]]', ' See [[wiki/refund-timing]].'),
  'wiki/settlement-ko.md': draft('Settlement schedule and fees', ['sources/settlement-policy.md'], '- Settlement runs on T+3. [[src:sources/settlement-policy.md#p3]]'),
};

type Row = { code: string; page: string; line: string };
const byField = (a: Row, b: Row) => a.code.localeCompare(b.code) || a.page.localeCompare(b.page) || a.line.localeCompare(b.line);
/** The same set `tests/fixtures/wiki-report-folder.mjs` hands the contract test. */
const EXPECTED: ReadonlyArray<Row & { advisory: boolean }> = [
  { code: 'citation-target-missing', page: 'refund-timing', line: '', advisory: false },
  { code: 'uncited-fact', page: 'merchant-onboarding', line: ':19', advisory: false },
  { code: 'uncited-fact', page: 'merchant-onboarding', line: ':20', advisory: false },
  { code: 'orphan-page', page: 'settlement-ko', line: '', advisory: true },
  { code: 'shared-source-unlinked', page: 'settlement-ko', line: '', advisory: true },
  { code: 'shared-source-unlinked', page: 'settlement', line: '', advisory: true },
];
const rows = (advisory: boolean) => EXPECTED.filter((row) => advisory || !row.advisory).map(({ code, page, line }) => ({ code, page, line })).sort(byField);

/** One row per finding, read from each page door's paragraph, with the line in the `:19` shape. */
function readReport(): Row[] {
  const out: Row[] = [];
  for (const group of document.querySelectorAll('[data-testid="library-structural-group"]')) {
    const code = group.getAttribute('data-code') ?? '';
    for (const door of group.querySelectorAll('[data-testid="library-structural-finding"] [data-testid="library-finding-page"]')) {
      const page = (door.textContent ?? '').trim();
      const lines = [...(door.closest('p')?.textContent ?? '').matchAll(/line (\d+)/g)].map((match) => `:${match[1]}`);
      if (lines.length === 0) out.push({ code, page, line: '' });
      else for (const line of lines) out.push({ code, page, line });
    }
  }
  return out.sort(byField);
}

async function openAdvisoryFold() {
  const fold = await screen.findByTestId('library-advisory-fold');
  expect(fold).toHaveAttribute('aria-expanded', 'false');
  press(fold);
  await waitFor(() => expect(fold).toHaveAttribute('aria-expanded', 'true'));
}

describe("the structural check is the app's own", () => {
  it('opens a report listing every planted finding with no agent and no press', async () => {
    await openLibrary({ files: PLANTED, runtimes: 'none' });
    await openWikiPlace();
    await screen.findByTestId('library-open-report');
    expect(within(screen.getByTestId('library-index')).queryByTestId('library-agent-missing')).toBeNull();
    expect(screen.queryByTestId('library-lint')).toBeNull();
    const reason = /No verified coding agent is set up on this computer/;
    expect(screen.queryAllByText(reason)).toHaveLength(0);
    press(screen.getByTestId('library-open-sources'));
    press(await screen.findByTestId('library-guide-open'));
    const guide = await screen.findByTestId('library-guide-popover');
    expect(guide.querySelectorAll('[data-landing-blocked-reason]')).toHaveLength(1);
    expect(within(guide).getAllByText(reason)).toHaveLength(1);
    expect(screen.getAllByText(reason)).toHaveLength(1);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('library-guide-popover')).toBeNull());
    expect(screen.queryByTestId('library-strip-offtemplate')).toBeNull();

    const rowState = () => {
      const row = screen.getByTestId('library-open-report');
      return { state: row.getAttribute('data-report-state'), current: row.getAttribute('aria-current'), running: within(row).queryByTestId('library-report-running') !== null, unseen: within(row).queryByTestId('library-report-unseen') !== null };
    };
    await openWikiPlace();
    press(screen.getByTestId('library-open-report'));
    await screen.findByTestId('library-check-structural');
    const entered = rowState();
    expect(entered).toEqual({ state: null, current: 'page', running: false, unseen: false });
    expect(screen.queryByTestId('library-report-open')).toBeNull();
    press(screen.getByTestId('library-index-home'));
    await screen.findByTestId('library-question-desk');
    press(await screen.findByTestId('library-open-report'));
    await screen.findByTestId('library-check-structural');
    expect(rowState()).toEqual(entered);

    await waitFor(() => expect(readReport()).toEqual(rows(false)));
    expect(screen.getByTestId('library-advisory-fold')).toHaveTextContent('3');
    await openAdvisoryFold();
    await waitFor(() => expect(readReport()).toEqual(rows(true)));
    const head = screen.getByTestId('library-check-structural-head');
    for (const fact of ['4 pages', '2 not following the template', '6 findings']) expect(head).toHaveTextContent(fact);
    expect(screen.getByTestId('library-check-structural')).not.toHaveTextContent('has not read these pages yet');
    expect(screen.getByTestId('library-check-semantic')).toHaveTextContent('has not read these pages yet');

    const notice = within(screen.getByTestId('library-check-report').querySelector('header')!).getByTestId('library-check-report-agent-missing');
    expect(notice).toHaveTextContent('check the wiki');
    expect(within(notice).getByTestId('library-check-report-agent-missing-door')).toHaveAttribute('href', expect.stringMatching(/\/agents/));
    expect(screen.queryByTestId('library-check-report-lint')).toBeNull();
    expect(screen.queryByTestId('library-finding-fix')).toBeNull();
    press(within(document.querySelector<HTMLElement>('[data-testid="library-structural-group"][data-code="citation-target-missing"]')!).getAllByTestId('library-finding-page')[0]!);
    await screen.findByTestId('library-reading-pane');
  });

  it('lists the same findings after the app quits and reopens, with the advisory fold closed again', async () => {
    const page = await openLibrary({ files: PLANTED, runtimes: 'none' });
    await openWikiPlace();
    press(await screen.findByTestId('library-open-report'));
    await openAdvisoryFold();
    await waitFor(() => expect(readReport()).toEqual(rows(true)));
    page.leave();
    await page.visit();
    await screen.findByTestId('library-wiki');
    press(await screen.findByTestId('library-open-report'));
    await openAdvisoryFold();
    await waitFor(() => expect(readReport()).toEqual(rows(true)));
  });
});

const wikiPage = (title: string) => `---\ntitle: ${title}\ncreated_by: agent:claude\ncompiled_at: 2026-09-06T10:00:00Z\nsources:\n  - sources/architecture.docx\nsource_hash:\n  sources/architecture.docx: 3b1f0a00000000000000000000000000000000000000000000000000000000ab\nstatus: draft\nsummary: ${title}.\n---\n\n## Summary\n\n${title}.\n\n## Facts\n\n- A fact. [[src:sources/architecture.docx#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`;
const CHECK_FILES = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n',
  'sources/architecture.docx': 'Architecture evidence\n',
  'wiki/alpha.md': wikiPage('Alpha'),
  'wiki/beta.md': wikiPage('Beta'),
  'wiki/gamma.md': wikiPage('Gamma'),
};
/** The answer the brief asks for: prose, then the one machine-readable block with three findings. */
const THREE_FINDINGS = ['Three findings.', '', '```json', JSON.stringify({
  counts: { disagreement: 1, superseded: 1, missingLink: 1, nameWithoutPage: 0, uncertain: 0 },
  findings: [
    { code: 'disagreement', pages: ['wiki/alpha', 'wiki/beta'], summary: 'Alpha and Beta give two launch dates.' },
    { code: 'superseded', pages: ['wiki/gamma'], summary: 'Gamma keeps a plan a later page replaced.' },
    { code: 'missing-link', pages: ['wiki/alpha', 'wiki/gamma'], summary: 'Alpha and Gamma do not link each other.' },
  ],
  nodeCandidates: [],
}), '```'].join('\n');

/** Presses Check the wiki, waits for the agent to hold the brief, puts the conversation away and goes back to the Library home. */
async function startCheck(): Promise<LibraryPage> {
  const page = await openLibrary({ files: CHECK_FILES });
  await openWikiPlace();
  press(await screen.findByTestId('library-open-report'));
  press(await screen.findByTestId('library-check-report-lint'));
  await prompted(page.bridge);
  // Below 1280 the opened conversation is drawn over the page, so a person puts it away first.
  press(within(await screen.findByTestId('library-agent-dock')).getByTestId('acp-dock-close'));
  await waitFor(() => expect(screen.getByTestId('library-agent-dock-frame')).toHaveAttribute('data-dock-state', 'put-away'));
  const library = screen.getByTestId('library-page');
  press(screen.getByTestId('library-index-home'));
  await waitFor(() => expect(library).toHaveAttribute('data-library-state', 'nothing-open'));
  return page;
}

const card = () => screen.getByTestId('work-run-card');

describe('a wiki check keeps running away from the Library', () => {
  it('finishes while another screen is open and leaves its findings unread in the Library', async () => {
    const page = await startCheck();
    await page.away();
    await waitFor(() => expect(card()).toHaveAttribute('data-phase', 'running'));
    page.bridge.agent.read();
    page.bridge.agent.answer(THREE_FINDINGS);
    await waitFor(() => expect(page.bridge.writes.map((write) => write.path)).toContain('wiki/_log.md'));
    expect(page.bridge.named('acp_stop')).toEqual([]);
    await waitFor(() => expect(card()).toHaveAttribute('data-phase', 'found'));
    expect(screen.getByTestId('work-run-title')).toHaveTextContent('3 findings on 3 pages');

    await page.back();
    await screen.findByTestId('library-report-unseen');
    press(screen.getByTestId('library-open-report'));
    await waitFor(() => expect(screen.getAllByTestId('library-finding')).toHaveLength(3));
    await waitFor(() => expect(screen.queryByTestId('library-report-unseen')).toBeNull());
  });

  it.each([
    ['from the Library home', false],
    ['from its Check results', true],
  ])('keeps the found card for a check that ends while the Library is being left %s', async (_where, fromResults) => {
    const page = await startCheck();
    if (fromResults) {
      press(screen.getByTestId('library-open-report'));
      await screen.findByTestId('library-check-stage');
      // The stage draws the run in place, so the card fades out.
      await waitFor(() => expect(screen.queryByTestId('work-run-card')).toBeNull());
    }
    const leaving = page.away();
    page.bridge.agent.answer(THREE_FINDINGS);
    expect(screen.queryByTestId('library-page')).not.toBeNull();
    await leaving;
    await waitFor(() => expect(card()).toHaveAttribute('data-phase', 'found'));
    expect(card()).toHaveAttribute('data-state', 'open');
    expect(screen.getByTestId('work-run-title')).toHaveTextContent('3 findings on 3 pages');
  });

  it('stops from the card elsewhere and writes nothing to the wiki log', async () => {
    const page = await startCheck();
    await page.away();
    const writesBefore = page.bridge.writes.length;
    press(await screen.findByTestId('work-run-stop'));
    await waitFor(() => expect(screen.queryByTestId('work-run-card')).toBeNull());
    await waitFor(() => expect(page.bridge.lines('session/cancel')).toHaveLength(1));
    expect(page.bridge.named('acp_stop')).toEqual([]);
    await page.back();
    press(await screen.findByTestId('library-open-report'));
    await waitFor(() => expect(screen.getByTestId('library-check-lede')).toHaveTextContent('You stopped this check. Nothing was reported, and no file was changed.'));
    expect(page.bridge.writes.slice(writesBefore).map((write) => write.path)).not.toContain('wiki/_log.md');
  });
});
