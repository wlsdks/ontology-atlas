import { openLibrary, pathsUnder, press, prompted, tabbable } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { noteTextThroughRust } from '@/tests/helpers/text-commands';
import enMessages from '../../../../../messages/en.json';

const SOURCE = 'sources/storage.md';
const AUDIT = 'sources/audit.md';
const ANSWER = 'wiki/answers/original.md';
const ORIGINAL = 'Keep records for 24 days.\nThe owner must approve external communication.\n';
const REVISED = 'Keep records for 18 days, replacing the previous 24-day guidance.\nThe owner must approve external communication.\n';
const AUDIT_TEXT = 'The audit worksheet lists 24 days.\nThe worksheet review is pending.\n';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const OLD_BODY = `## Summary
The recorded period is 24 days.

## Facts
- Storage guidance says 24 days. [[src:${SOURCE}#l1]]

## Decisions
- Human note: do not announce externally until the owner approves. [[src:${SOURCE}#l2]]

## Open questions
- The audit worksheet is not yet reviewed. [[src:${AUDIT}#l2]]

## Not in sources
- No signed approval was provided.
`;
const NEW_BODY = `## Summary
The storage guidance changed to 18 days; the audit worksheet still disagrees.

## Facts
- Storage guidance now says 18 days. [[src:${SOURCE}#l1]]

## Decisions
- Human note: do not announce externally until the owner approves. [[src:${SOURCE}#l2]]

## Open questions
- The audit worksheet is not yet reviewed. [[src:${AUDIT}#l2]]
- The audit worksheet says 24 days while storage guidance says 18. Both accounts remain unresolved. [[src:${AUDIT}#l1]] [[src:${SOURCE}#l1]]

## Not in sources
- No signed approval was provided.
`;
const OLD_PAGE = `---
title: What is the retention policy?
created_by: human
compiled_at: 2026-09-10T00:00:00Z
sources: [${SOURCE}, ${AUDIT}]
source_hash:
  ${SOURCE}: unmeasured
  ${AUDIT}: unmeasured
status: draft
summary: Retained account of the policy.
answer_thread: wiki/answers/original
answer_observed_at: 2026-09-10T00:00:00Z
answer_scope_sources: [${SOURCE}, ${AUDIT}]
answer_source_observations:
  ${SOURCE}: ${hash(ORIGINAL)}
  ${AUDIT}: ${hash(AUDIT_TEXT)}
---
${OLD_BODY}`;
const PROJECT = '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Knowledge review\nslug: knowledge-review\n---\n# Knowledge review\n';
const FILES = { 'project.md': PROJECT, [SOURCE]: ORIGINAL, [AUDIT]: AUDIT_TEXT, [ANSWER]: OLD_PAGE };

async function open(options: Parameters<typeof openLibrary>[0] = {}) {
  const page = await openLibrary({ files: FILES, address: '/en/library/?tab=sources', ...options });
  await screen.findByTestId('sources-overview');
  return page;
}

async function generateDraft(page: Awaited<ReturnType<typeof open>>) {
  press(await screen.findByTestId('answer-refresh-start'));
  await prompted(page.bridge);
  page.bridge.agent.answer(NEW_BODY);
  press(await screen.findByTestId('answer-review-open'));
  return screen.findByTestId('answer-comparison');
}

describe('Library retained answer refresh', () => {
  it('turns a changed original into a compared, retained revision that keeps the earlier uncertainty', async () => {
    const page = await open();
    press(await screen.findByTestId('library-questions-open'));
    await waitFor(() => expect(screen.getByTestId('answer-evidence-state')).toHaveAttribute('data-state', 'unchanged'));
    page.bridge.write(SOURCE, REVISED);
    await waitFor(() => expect(screen.getByTestId('answer-evidence-state')).toHaveAttribute('data-state', 'changed'));
    const comparison = await generateDraft(page);
    expect(within(comparison).getByTestId('answer-comparison-before')).toHaveTextContent('24 days');
    expect(within(comparison).getByTestId('answer-comparison-after')).toHaveTextContent('Both accounts remain unresolved');
    expect(pathsUnder(page.bridge, 'wiki/answers')).toEqual([ANSWER]);

    press(within(comparison).getByTestId('answer-comparison-after').querySelector<HTMLElement>(`button[data-source-path="${SOURCE}"][data-source-anchor="l1"]`)!);
    await waitFor(() => expect(screen.queryByTestId('answer-comparison')).toBeNull());
    expect(await screen.findByTestId('library-source-arrival')).toHaveAttribute('data-anchor', 'l1');
    const review = screen.getByTestId('answer-review-open');
    press(review);
    const reopened = await screen.findByTestId('answer-comparison');
    expect(tabbable(within(reopened).getByTestId('answer-revision-save'))).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('answer-comparison')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('answer-review-open')).toHaveFocus());

    press(screen.getByTestId('answer-review-open'));
    press(await screen.findByTestId('answer-revision-save'));
    await waitFor(() => expect(screen.queryByTestId('answer-comparison')).toBeNull());
    fireEvent.click(await screen.findByText('1 earlier answer'));
    const nextPath = pathsUnder(page.bridge, 'wiki/answers').find((path) => path !== ANSWER)!;
    expect(page.bridge.text(ANSWER)).toBe(OLD_PAGE);
    expect(page.bridge.text(SOURCE)).toBe(REVISED);
    const next = await noteTextThroughRust(page.bridge.text(nextPath)!);
    expect(next.frontmatter.answer_previous).toBe('wiki/answers/original');
    expect(next.frontmatter.source_hash).toEqual({ [SOURCE]: 'unmeasured', [AUDIT]: 'unmeasured' });
    expect(next.body).toContain('## Open questions\n- The audit worksheet is not yet reviewed.');
    expect(next.body).toContain('Human note: do not announce externally');
    // The earlier answer opens from the one that replaced it, and leads back.
    press(screen.getByTestId('answer-earlier-open'));
    const replaced = await screen.findByTestId('replaced-answer-context');
    expect(replaced).toHaveTextContent('This is an earlier answer. A newer one has replaced it.');
    expect(replaced).toHaveTextContent('The storage guidance changed to 18 days');
    expect(screen.queryByTestId('answer-refresh-start')).toBeNull();
    press(screen.getByTestId('answer-open-current'));
    expect(await screen.findByTestId('answer-refresh-start')).toBeEnabled();
    press(screen.getByRole('button', { name: 'Back to questions' }));
    const door = await screen.findByTestId('library-questions-open');
    door.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('What is the retention policy?');
  });

  it('refuses to save over a human edit made during the refresh, and the edit survives', async () => {
    const page = await open();
    press(await screen.findByTestId('library-questions-open'));
    page.bridge.write(SOURCE, REVISED);
    await waitFor(() => expect(screen.getByTestId('answer-evidence-state')).toHaveAttribute('data-state', 'changed'));
    const comparison = await generateDraft(page);
    const corrected = `${OLD_PAGE}\nHuman correction made during the review.\n`;
    page.bridge.write(ANSWER, corrected);
    await waitFor(() => expect(page.bridge.text(ANSWER)).toBe(corrected));
    press(within(comparison).getByTestId('answer-revision-save'));
    expect(await within(comparison).findByRole('alert')).toHaveTextContent('changed');
    expect(page.bridge.text(ANSWER)).toBe(corrected);
    expect(pathsUnder(page.bridge, 'wiki/answers')).toEqual([ANSWER]);
  });


  it('keeps a running refresh reopenable after its conversation closes, and Stop leaves the answer as it was', async () => {
    const page = await open();
    press(await screen.findByTestId('library-questions-open'));
    expect(await screen.findByTestId('answer-refresh-start')).toHaveTextContent(enMessages.library.answers.refresh);
    press(screen.getByTestId('answer-refresh-start'));
    await prompted(page.bridge);
    press(screen.getByRole('button', { name: 'Close conversation' }));
    const reopen = await screen.findByTestId('library-open-conversation');
    expect(reopen).toHaveTextContent('Conversation');
    press(reopen);
    press(await screen.findByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(screen.getByTestId('answer-refresh-start')).toBeEnabled());
    await waitFor(() => expect(screen.getByTestId('retained-answer-context')).toHaveTextContent(enMessages.failures['answer-turn-incomplete']));
    expect(page.bridge.text(ANSWER)).toBe(OLD_PAGE);
  });

  it.each([
    { retained: true, kind: 'compile', manual: true, name: 'asks before a retained answer write during compilation' },
    { retained: false, kind: 'compile', manual: false, name: 'allows an ordinary valid write-up during compilation' },
    { retained: false, kind: 'refresh', manual: true, name: 'asks before any page write during answer refresh' },
    { retained: false, kind: 'report', manual: true, name: 'asks before any page write while a question is answered' },
  ])('in automatic page mode $name', async ({ retained, kind, manual }) => {
    const validWriteUp = `${OLD_PAGE.split('answer_thread:')[0]}---\n${OLD_BODY}`;
    const page = await openLibrary({
      files: FILES, permissionFile: retained ? ANSWER : 'wiki/storage.md', permissionText: validWriteUp, filePermission: true, pathVerdict: 'allow-inside-vault',
      storage: { 'library.wikiWriteMode': 'auto', 'atlas.agents.askBeforeEveryWrite': 'off' }, address: `/en/library/?tab=${kind === 'report' ? 'wiki' : 'sources'}`,
    });
    if (kind === 'refresh') {
      press(await screen.findByTestId('library-questions-open'));
      press(await screen.findByTestId('answer-refresh-start'));
    } else if (kind === 'report') {
      fireEvent.change(await screen.findByTestId('question-desk-input'), { target: { value: 'How long are records kept?' } });
      press(screen.getByTestId('question-desk-search'));
      press(await screen.findByTestId('question-desk-summarize'));
    } else {
      press(await screen.findByTestId('library-progress-continue'));
    }
    await prompted(page.bridge);
    page.bridge.agent.read();
    page.bridge.agent.wait();
    if (manual) {
      const card = await screen.findByTestId('acp-permission-card');
      await waitFor(() => expect(card, 'Rust judges the page after the card is drawn').toHaveTextContent('The page keeps its shape'));
      press(screen.getByTestId('acp-permission-reject'));
    } else {
      await waitFor(() => expect(page.bridge.sent.some(({ method, message }) => method === 'response' && message.id === 902
        && (message.result as { outcome?: { optionId?: string } } | undefined)?.outcome?.optionId === 'allow')).toBe(true));
    }
    expect(page.bridge.text(ANSWER)).toBe(OLD_PAGE);
  });

  it.each(['refresh', 'report'])('asks before Atlas\'s own tool changes a concept during a turn that only answers (%s)', async (kind) => {
    const page = await openLibrary({
      files: { ...FILES, 'capabilities/task-review.md': '---\nuid: 00000000-0000-4000-8000-000000000002\nkind: capability\ntitle: Task review\nslug: capabilities/task-review\n---\n# Task review\n' },
      permissionKind: 'ontology-patch', pathVerdict: 'allow-inside-vault',
      storage: { 'library.wikiWriteMode': 'auto', 'atlas.agents.askBeforeEveryWrite': 'off' }, address: `/en/library/?tab=${kind === 'report' ? 'wiki' : 'sources'}`,
    });
    if (kind === 'refresh') {
      press(await screen.findByTestId('library-questions-open'));
      press(await screen.findByTestId('answer-refresh-start'));
    } else {
      fireEvent.change(await screen.findByTestId('question-desk-input'), { target: { value: 'How long are records kept?' } });
      press(screen.getByTestId('question-desk-search'));
      press(await screen.findByTestId('question-desk-summarize'));
    }
    await prompted(page.bridge);
    page.bridge.agent.read();
    page.bridge.agent.wait();
    expect(await screen.findByTestId('acp-permission-card')).toBeInTheDocument();
    expect(page.bridge.sent.some(({ method, message }) => method === 'response' && message.id === 902)).toBe(false);
  });

  it('holds Allow on a page write until the app has checked the page, then sends the press', async () => {
    const page = await openLibrary({
      files: FILES, permissionFile: ANSWER, permissionText: OLD_PAGE, filePermission: true, address: '/en/library/?tab=sources',
    });
    let letGo!: () => void;
    const held = new Promise<void>((resolve) => { letGo = resolve; });
    const { invoke } = page.bridge;
    page.bridge.invoke = async (command, args) => {
      if (command === 'wiki_judge_page_write') await held;
      return invoke(command, args);
    };
    press(await screen.findByTestId('library-questions-open'));
    press(await screen.findByTestId('answer-refresh-start'));
    await prompted(page.bridge);
    page.bridge.agent.read();
    page.bridge.agent.wait();
    const card = await screen.findByTestId('acp-permission-card');
    expect(card).toHaveTextContent(enMessages.acpChat.permission.pageChecking);
    expect(within(card).getByTestId('acp-permission-allow')).toBeDisabled();
    expect(within(card).getByTestId('acp-permission-reject')).toHaveFocus();

    letGo();
    expect(await screen.findByText(enMessages.acpChat.permission.pageFits)).toBeInTheDocument();
    expect(within(card).getByTestId('acp-permission-reject')).toHaveFocus();
    press(within(card).getByTestId('acp-permission-allow'));
    await waitFor(() => expect(page.bridge.sent.find(({ method, message }) => method === 'response' && message.id === 902)?.message.result)
      .toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } }));
  });
});
