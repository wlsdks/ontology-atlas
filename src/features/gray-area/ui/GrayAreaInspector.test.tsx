import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { invokeOf, type OperationFakes } from '@/tests/helpers/fake-operations';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ChangeRead, GrayAreaStop, LeftOut } from '../contract';
import type { RecordedAnalysis } from '@/shared/contract/vault';
import { answeredEvidence } from '../model/answered-evidence.fixture';
import type { GrayAreaSnapshot } from '../model/tauri-gray-area';
import { readArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import en from '../messages/en/grayArea.json';
import ko from '../messages/ko/grayArea.json';
import talkBox from '../../../../messages/en/talkBox.json';
import { buildGrayAreaCandidates } from '../model/candidates';
import { checkMemoryKey, forgetGrayArea } from '../model/check/forget';
import { buildGrayAreaInvestigation } from '../model/investigation';
import { parseInvestigationPacket } from '../model/investigation-record';
import { GrayAreaInspector, type GrayAreaInspectorProps } from './GrayAreaInspector';
import { checkingLabel } from './panel-parts';

const runtime = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: runtime.invoke }));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
beforeEach(() => { runtime.invoke.mockReset(); Element.prototype.scrollIntoView = vi.fn(); });

const digest = `sha256:${'a'.repeat(64)}`;
const access = { kind: 'needs-access' as const, sourcePath: '/fixture/source', bindingDigest: digest, isUntilQuit: false };
const preview = { kind: 'ready' as const, sourcePath: access.sourcePath, sourceId: 'source', bindingDigest: digest, maxFiles: 2000 };
const projectUid = '11111111-1111-4111-8111-111111111111';
const uid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const selection = { projectSlug: 'project', projectUid, uids: [uid], names: ['Coupon'], projectName: 'Shop', label: 'Coupon', key: 'opening' };
afterEach(() => { cleanup(); forgetGrayArea(selection); });

const drift = { slug: 'elements/a', path: 'src/a.ts', documentChangedAt: '2026-11-13T00:00:00Z', documentCommit: 'd'.repeat(40), sourceChangedAt: '2026-12-22T00:00:00Z', sourceCommit: 'e'.repeat(40), subject: 'feat: lower case' };
const snapshot: GrayAreaSnapshot = {
  snapshotId: digest, measuredAt: '2026-12-23T00:00:00.000Z',
  basis: { projectSlug: 'project', selectedUids: [uid], sourceId: 'source', sourceFingerprint: digest, graphDigest: digest, bodyDigest: digest, bindingDigest: digest },
  nodes: [{ uid, slug: 'elements/a', title: 'Coupon', names: { display_ko: '쿠폰' }, kind: 'element', path: 'src/a.ts', definition: 'Cuts the spaces. Nothing else.', body: 'Cuts the spaces.', bodyDigest: digest }],
  edges: [], imports: [], drift: [drift], recordedReads: [], witnesses: [],
  coverage: { filesScanned: 1, maxFiles: 2000, importsAvailable: true, importsLimited: false, unresolvedImports: 0, unsupported: [], readsLimited: false, recordedReadsTotal: 0, dates: 'compared', undated: 0, limits: [] },
};
const change = { kind: 'lines' as const, isCut: false, parts: [{ within: 'export function redeem() {', lines: [{ isAdded: false, text: '  trim();' }, { isAdded: true, text: '  lower();' }] }] };

const noReviews = {};

/** The native side: what each operation answers, over these defaults, and each older command. */
function native(fakes: OperationFakes = {}, commands: Record<string, () => unknown> = {}) {
  const defaults: OperationFakes = {
    gray_area_scope: () => preview,
    gray_area_evidence: () => answeredEvidence(snapshot),
    gray_area_standing: () => true,
    gray_area_change: () => change,
    talk_words_shown: ({ texts }) => ({ shown: texts.map(() => null) }),
  };
  runtime.invoke.mockImplementation(invokeOf({ ...defaults, ...fakes }, (command) => commands[command]?.()));
}
type Answers = NonNullable<OperationFakes['gray_area_evidence']>;
const refuse = (reason: unknown) => () => Promise.reject(reason);
const stop = (why: GrayAreaStop, leftOut: LeftOut[] = []) => () => ({ kind: 'stopped' as const, why, leftOut });
const calls = (command: string) => runtime.invoke.mock.calls.filter(([name]) => name === command);

function panel(props: Partial<GrayAreaInspectorProps> = {}, locale = 'en') {
  const nothing = () => {};
  return (
    <IntlProvider locale={locale} timeZone="UTC" messages={{ grayArea: locale === 'ko' ? ko : en, talkBox }}>
      <GrayAreaInspector
        open vaultPath="/fixture/vault" selection={selection} revision="1" reviews={noReviews} reviewing={false} history={null}
        agent={{ label: 'Claude', busy: false, run: null, onOpenChat: nothing }} nameOf={(slug) => slug}
        onClose={nothing} onFocus={nothing} onNarrowScope={nothing} onEdit={nothing} onStillRight={nothing}
        {...props}
      />
    </IntlProvider>
  );
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** The check waits for the folder it would read; a press before that is one on a disabled button. */
async function pressCheck(name = en.check) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}
async function checked(props: Partial<GrayAreaInspectorProps> = {}) {
  const view = render(panel(props));
  await pressCheck();
  return view;
}
async function openedPage(props: Partial<GrayAreaInspectorProps> = {}) {
  const view = await checked(props);
  fireEvent.click(await screen.findByTestId('gray-area-changed-source'));
  await screen.findByTestId('gray-area-changed-code');
  return view;
}

it.each(['en', 'ko'])('offers the bound folder and its picker when the app may not read it, in %s', async (locale) => {
  native({ gray_area_scope: () => access });
  render(panel({}, locale));
  const copy = locale === 'ko' ? ko : en;
  expect(await screen.findByRole('button', { name: copy.selectSourceFolder })).toBeVisible();
  expect(screen.getByText(copy.sourceAccessHint.replace('{path}', access.sourcePath))).toBeVisible();
  expect(calls('gray_area_evidence')).toHaveLength(0);
});
it('says a choice lasts until Atlas quits when a newer Atlas wrote the code folders', async () => {
  native({ gray_area_scope: () => ({ ...access, isUntilQuit: true }) });
  render(panel());
  expect(await screen.findByRole('button', { name: en.selectSourceFolder })).toBeVisible();
  expect(screen.getByText(en.sourceAccessNewerHint.replace('{path}', access.sourcePath))).toBeVisible();
});
it.each(['vault-root-not-granted', 'binding-invalid', 'binding-ambiguous', 'unexplained', 'unsupported-platform'] as const)('offers no folder picker for %s', async (reason) => {
  native({ gray_area_scope: reason === 'vault-root-not-granted' ? () => ({ refused: { code: reason, class: 'not-allowed', retry: { kind: 'never' } } }) : stop(reason) });
  render(panel());
  await screen.findByTestId('gray-area-unavailable');
  expect(screen.queryByRole('button', { name: en.selectSourceFolder })).toBeNull();
});
it.each([
  ['nothing', () => null, null],
  ['a folder that cannot be read', refuse('picker_failed'), en.sourceSelectionFailed],
  ['another folder', () => '/fixture/other', en.sourceSelectionMismatch],
])('reads no code after the picker gives %s, and gives its button the focus back', async (_, picked, said) => {
  native({ gray_area_scope: () => access });
  render(panel());
  const button = await screen.findByRole('button', { name: en.selectSourceFolder });
  native({ gray_area_scope: stop('source-selection-mismatch') }, { pick_source_directory: picked });
  fireEvent.click(button);
  await waitFor(() => expect(calls('pick_source_directory')).toHaveLength(1));
  await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'));
  if (said) expect(screen.getByText(said)).toBeVisible();
  expect(button).toHaveFocus();
  expect(calls('gray_area_evidence')).toHaveLength(0);
});
it('keeps the check a separate press after the folder was picked', async () => {
  native({ gray_area_scope: () => access });
  render(panel());
  const pick = await screen.findByRole('button', { name: en.selectSourceFolder });
  native({}, { pick_source_directory: () => access.sourcePath });
  fireEvent.click(pick);
  const check = await screen.findByRole('button', { name: en.check });
  expect(runtime.invoke).toHaveBeenCalledWith('gray_area_scope', { vaultPath: '/fixture/vault', projectSlug: 'project', picked: { sourcePath: access.sourcePath, expectedBindingDigest: digest } });
  expect(calls('gray_area_evidence')).toHaveLength(0);
  fireEvent.click(check);
  expect(runtime.invoke).toHaveBeenCalledWith('gray_area_evidence', expect.objectContaining({ expectedBindingDigest: digest, selectedUids: [uid] }));
});
it('drops what the picker gives once another check was opened', async () => {
  let picked: (path: string) => void = () => {};
  native({ gray_area_scope: () => access }, { pick_source_directory: () => new Promise((resolve) => { picked = resolve; }) });
  const view = render(panel());
  fireEvent.click(await screen.findByRole('button', { name: en.selectSourceFolder }));
  view.rerender(panel({ selection: { ...selection, key: 'another' } }));
  await screen.findByRole('button', { name: en.selectSourceFolder });
  await act(async () => picked(access.sourcePath));
  expect(calls('gray_area_scope').some(([, asked]) => asked.picked)).toBe(false);
});
it('without a local folder it says so and reads nothing', () => {
  render(panel({ vaultPath: null }));
  expect(screen.getByTestId('gray-area-local-folder-required')).toBeVisible();
  expect(runtime.invoke).not.toHaveBeenCalled();
});

it('puts the sentence beside the code that changed after it, and goes back to the row it came from', async () => {
  native();
  await checked();
  const row = await screen.findByTestId('gray-area-changed-source');
  expect(row).toHaveTextContent('Cuts the spaces.');
  expect(row).not.toHaveTextContent('Nothing else.');
  expect(row).toHaveTextContent('feat: lower case');
  expect(calls('gray_area_change')).toHaveLength(0);
  fireEvent.click(row);
  const back = screen.getByRole('button', { name: en.back });
  expect(back).toHaveFocus();
  expect(screen.getByText('Cuts the spaces. Nothing else.')).toBeVisible();
  const code = await screen.findByTestId('gray-area-changed-code');
  expect(code).toHaveTextContent('export function redeem() {- trim();+ lower();');
  fireEvent.click(back);
  expect(screen.getByTestId('gray-area-changed-source')).toHaveFocus();
  fireEvent.click(screen.getByTestId('gray-area-changed-source'));
  await screen.findByTestId('gray-area-changed-code');
  expect(calls('gray_area_change')).toHaveLength(1);
});
it('Escape goes from a page to the list, then closes', async () => {
  native();
  const onClose = vi.fn();
  await openedPage({ onClose });
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.getByTestId('gray-area-changed-source')).toBeVisible();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledOnce();
});
it('shows the code as it was read when its change has no lines to show', async () => {
  native({
    gray_area_evidence: () => answeredEvidence({ ...snapshot, witnesses: [{ path: 'src/a.ts', status: 'read', text: 'lower();', actualRange: { startLine: 3, endLine: 9 } }] }),
    gray_area_change: () => ({ kind: 'no-lines' }),
  });
  await checked();
  fireEvent.click(await screen.findByTestId('gray-area-changed-source'));
  expect(await screen.findByText(en.codeNone)).toBeVisible();
  expect(screen.getByTestId('gray-area-source-excerpt')).toHaveTextContent('lower();');
});

it('Still right takes the row away once the mark is written, and its Undo brings it back', async () => {
  let found = snapshot;
  native({ gray_area_evidence: () => answeredEvidence(found) });
  const onStillRight = vi.fn();
  const view = await openedPage({ onStillRight });
  press(en.right);
  await waitFor(() => expect(onStillRight).toHaveBeenCalledExactlyOnceWith('elements/a', 'Coupon'));
  expect(screen.getByTestId('gray-area-finding')).toBeVisible();
  found = { ...snapshot, snapshotId: 'after', drift: [] };
  view.rerender(panel({ onStillRight, reviews: { 'elements/a': { after: 'mark' } }, revision: '2' }));
  expect(screen.queryByTestId('gray-area-changed-source')).toBeNull();
  expect(await screen.findByTestId('gray-area-nothing-found')).toBeVisible();
  await waitFor(() => expect(calls('gray_area_evidence')).toHaveLength(2));
  expect(screen.queryByTestId('gray-area-stale')).toBeNull();
  found = snapshot;
  view.rerender(panel({ onStillRight, reviews: noReviews, revision: '3' }));
  expect(await screen.findByTestId('gray-area-changed-source')).toBeVisible();
});
it('puts a check that no longer describes the files in place of the answers, with the rows still readable', async () => {
  let stands = true;
  native({ gray_area_standing: () => stands });
  const onStillRight = vi.fn();
  const onEdit = vi.fn();
  const view = await openedPage({ onStillRight, onEdit });
  stands = false;
  press(en.right);
  expect(await screen.findByTestId('gray-area-stale')).toHaveTextContent(en.stale);
  expect(onStillRight).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: en.edit })).toBeNull();
  expect(screen.getByText('Cuts the spaces. Nothing else.')).toBeVisible();
  press(en.refresh);
  expect(await screen.findByRole('button', { name: en.edit })).toBeVisible();
  view.rerender(panel({ onStillRight, onEdit, revision: '2' }));
  expect(await screen.findByTestId('gray-area-stale')).toBeVisible();
});
it('stands on the same page when the person comes back from the document', async () => {
  native();
  const view = await openedPage();
  view.unmount();
  render(panel());
  expect(screen.getByTestId('gray-area-finding')).toHaveTextContent('Cuts the spaces.');
  expect(screen.getByTestId('gray-area-changed-code')).toBeVisible();
  expect(calls('gray_area_evidence')).toHaveLength(1);
});
it('hides a relation the code has until the person brings it back', async () => {
  const other = { ...snapshot.nodes[0], uid: 'b', slug: 'elements/b', title: 'Message', names: undefined, path: 'src/b.ts' };
  native({ gray_area_evidence: () => answeredEvidence({ ...snapshot, drift: [], nodes: [...snapshot.nodes, other], imports: [{ from: 'src/a.ts', to: 'src/b.ts', kind: 'static', sourceRole: 'production', importUsage: 'value' }] }) });
  const onAddRelation = vi.fn();
  await checked({ onAddRelation });
  fireEvent.click(await screen.findByTestId('gray-area-missing-link'));
  expect(screen.getByText('The code of Coupon uses the code of Message.')).toBeVisible();
  press(en.addRel);
  expect(onAddRelation).toHaveBeenCalledWith(expect.objectContaining({ slug: 'elements/a', relatedSlug: 'elements/b' }));
  press(en.hide);
  expect(screen.queryByTestId('gray-area-missing-link')).toBeNull();
  press('Show 1 hidden suggestion');
  expect(screen.getByTestId('gray-area-missing-link')).toBeVisible();
});

it('sends nothing before the press on Send, then exactly the text it shows, once', async () => {
  let release: (stands: boolean) => void = () => {};
  native({ gray_area_standing: () => new Promise((resolve) => { release = resolve; }) });
  const onAnalyze = vi.fn();
  await openedPage({ onAnalyze });
  press('Ask Claude');
  expect(screen.getByText(/^Sends this document, the related documents, the changed lines and the code that was read to Claude\./)).toBeVisible();
  press(en.seePrompt);
  const shown = screen.getByTestId('gray-area-exact-request').textContent!;
  expect(shown).toContain('+   lower();');
  expect(onAnalyze).not.toHaveBeenCalled();
  const send = screen.getByRole('button', { name: en.send });
  act(() => { send.click(); send.click(); });
  await waitFor(() => expect(calls('gray_area_standing')).toHaveLength(1));
  await act(async () => release(true));
  expect(onAnalyze).toHaveBeenCalledOnce();
  expect(onAnalyze.mock.calls[0]![0]).toBe(shown);
  expect(onAnalyze.mock.calls[0]![3]).toBe('/fixture/source');
  expect(parseInvestigationPacket(shown)).toMatchObject({ projectUid, candidate: { slug: 'elements/a' } });
});
it('with no agent gives the prompt to copy and the way to connect one', async () => {
  native();
  await openedPage({ agent: { label: null, busy: false, run: null, onOpenChat: () => {} } });
  press(en.askBtnNone);
  expect(screen.getByRole('button', { name: en.copyPrompt })).toBeVisible();
  expect(screen.getByRole('link', { name: en.connect })).toBeVisible();
  expect(screen.queryByRole('button', { name: en.send })).toBeNull();
});
it('while the conversation works on something else, leads there instead of sending', async () => {
  native();
  const onOpenChat = vi.fn();
  await openedPage({ agent: { label: 'Claude', busy: true, run: null, onOpenChat } });
  press('Ask Claude');
  expect(screen.getByText(en.continuation.busy)).toBeVisible();
  expect(screen.queryByRole('button', { name: en.send })).toBeNull();
  press(en.openChat);
  expect(onOpenChat).toHaveBeenCalledOnce();
});
it('says what the agent is doing about this finding, and stops it', async () => {
  native();
  const onStop = vi.fn();
  const finding = JSON.stringify(['changed-source', 'elements/a', null, null]);
  const agent = (state: 'running' | 'refused', waiting = false) => ({
    label: 'Claude', busy: false, onOpenChat: () => {},
    run: { finding, state, startedAt: Date.now(), waiting, step: { act: 'Read', target: 'src/a.ts' }, onStop },
  });
  const view = await openedPage({ agent: agent('running') });
  const block = screen.getByTestId('gray-area-run');
  expect(block).toHaveTextContent('Claude is checking');
  expect(block).toHaveTextContent('src/a.ts Read');
  expect(screen.getByRole('button', { name: 'Ask Claude' })).toBeDisabled();
  fireEvent.click(within(block).getByRole('button', { name: en.stop }));
  expect(onStop).toHaveBeenCalledOnce();
  view.rerender(panel({ agent: agent('running', true) }));
  expect(screen.getByText(en.runWaits)).toBeVisible();
  const held = agent('running');
  view.rerender(panel({ agent: { ...held, run: { ...held.run!, held: true } } }));
  expect(screen.getByText(en.runHeld)).toBeVisible();
  view.rerender(panel({ agent: agent('refused') }));
  expect(screen.getByText(en.continuation.refused)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Ask Claude' })).toBeEnabled();
});

const asked = { ...snapshot, drift: [{ ...drift, change }] };
function answerOf(over: Partial<RecordedAnalysis['origin']> = {}): RecordedAnalysis {
  return {
    id: '95f4ba81-41f7-483b-a617-2a4be815be32', createdAt: '2026-12-23T00:00:00.000Z', mode: 'meaning',
    scope: { projectSlug: 'project', projectUid, targetSlugs: ['elements/a'] },
    request: { id: 'request', text: buildGrayAreaInvestigation(asked, buildGrayAreaCandidates(asked)[0]!, { projectUid, explicit: true }) },
    origin: { surface: 'map', runtimeId: 'claude-acp', sessionId: 'session', userEventId: 'request', outcome: 'completed', ...over },
    basis: { sourceFingerprint: digest },
    answer: 'The first sentence still holds.',
  };
}
const history = (run: RecordedAnalysis) => ({ kind: 'read' as const, runs: [run], hasOlder: false, newer: 0, damaged: 0 });

it('shows the answer as nobody’s yet, and sends the request for a sentence at one press', async () => {
  native();
  const onAnalyze = vi.fn();
  const onPrepare = vi.fn();
  const line = 'Suggest the sentence.';
  await openedPage({ history: history(answerOf()), onAnalyze, onPrepare, asSent: (request, _row, asksFix) => `${asksFix ? line : 'Ask.'}\n\n${request}` });
  const answer = screen.getByTestId('gray-area-answer');
  expect(answer).toHaveTextContent('The first sentence still holds.');
  expect(answer).toHaveTextContent(en.answerNote);
  fireEvent.click(within(answer).getByRole('button', { name: en.seePrompt }));
  const seen = within(answer).getByTestId('gray-area-exact-request').textContent;
  expect(onAnalyze).not.toHaveBeenCalled();
  press(en.askFix);
  await waitFor(() => expect(onAnalyze).toHaveBeenCalledOnce());
  const [text, row, , , rests] = onAnalyze.mock.calls[0]!;
  expect(`${line}\n\n${text}`).toBe(seen);
  expect(text).toContain('"answer":"The first sentence still holds."');
  expect(row).toMatchObject({ slug: 'elements/a' });
  expect(rests).toEqual(answerOf());
  expect(onPrepare).not.toHaveBeenCalled();
  // Its answer is recorded as one about this finding.
  const proposed = { ...answerOf(), request: { ...answerOf().request, text }, answer: 'Cuts the spaces and lowers the case.\n\nIt replaces the first sentence.' };
  cleanup();
  forgetGrayArea(selection);
  await openedPage({ history: history(proposed), onAnalyze });
  const proposal = screen.getByTestId('gray-area-answer');
  expect(proposal).toHaveAttribute('data-status', 'current');
  expect(proposal).toHaveTextContent('Claude’s suggestion');
  expect(proposal).toHaveTextContent('Cuts the spaces and lowers the case.');
  expect(proposal).toHaveTextContent(en.proposalNote);
  expect(proposal).not.toHaveTextContent('It replaces');
  expect(screen.queryByRole('button', { name: en.askFix })).toBeNull();
});
it('puts that request in the conversation when only a draft can go there', async () => {
  native();
  const onPrepare = vi.fn();
  await openedPage({ history: history(answerOf()), onPrepare });
  press(en.askFix);
  await waitFor(() => expect(onPrepare).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('# Proposal'), expect.anything(), expect.anything(), '/fixture/source', answerOf()));
});
it.each([
  ['a person stopped', 'cancelled', en.stopped],
  ['that ended by itself', 'failed', en.continuation.partial],
] as const)('says of an answer %s what happened, and builds no request on it', async (_, outcome, said) => {
  native();
  await openedPage({ history: history(answerOf({ outcome })), onAnalyze: vi.fn() });
  expect(screen.getByTestId('gray-area-answer')).toHaveTextContent(said);
  expect(screen.queryByRole('button', { name: en.askFix })).toBeNull();
  cleanup();
  forgetGrayArea(selection);
  const run = { finding: JSON.stringify(['changed-source', 'elements/a', null, null]), state: outcome === 'cancelled' ? 'stopped' as const : 'broken' as const, startedAt: 0, waiting: false, step: null, onStop: null };
  await openedPage({ agent: { label: 'Claude', busy: false, run, onOpenChat: () => {} } });
  expect(screen.getByTestId('gray-area-run')).toHaveTextContent(said);
});
it.each([
  ['changed', { ...answerOf(), request: { ...answerOf().request, text: answerOf().request.text.replace(`"bodyDigest": "${digest}"`, '"bodyDigest": "older"') } }, 'stale'],
  ['unknown', { ...answerOf(), basis: { ...answerOf().basis, sourceFingerprint: 'older' } }, 'unknown'],
])('folds an older answer to one line that opens on a press: %s', async (why, run, status) => {
  native();
  await openedPage({ history: history(run), onAnalyze: vi.fn() });
  const answer = screen.getByTestId('gray-area-answer');
  expect(answer).toHaveAttribute('data-status', status);
  expect(answer).not.toHaveTextContent('The first sentence');
  const line = within(answer).getByRole('button');
  expect(line).toHaveTextContent(why === 'changed' ? 'the document or the code changed after it' : 'not known whether it still holds');
  fireEvent.click(line);
  expect(answer).toHaveTextContent('The first sentence still holds.');
  expect(within(answer).getByRole('button', { name: en.openChat })).toBeVisible();
  expect(screen.queryByRole('button', { name: en.askFix })).toBeNull();
});
it('shows the first paragraph of an answer, and the rest at a press', async () => {
  native();
  await openedPage({ history: history({ ...answerOf(), answer: '## Verdict\n\nIt no longer holds: the case is lowered.\n\n**Seen**\n\n- src/a.ts\n- src/b.ts' }) });
  const answer = screen.getByTestId('gray-area-answer');
  expect(answer).toHaveTextContent('It no longer holds: the case is lowered.');
  expect(answer).not.toHaveTextContent('Seen');
  fireEvent.click(within(answer).getByRole('button', { name: en.moreAnswer }));
  expect(answer).toHaveTextContent('src/b.ts');
});
it('leaves the empty lines at the ends of a change out of the panel, not out of what is sent', async () => {
  const line = (text: string) => ({ isAdded: true, text });
  native({ gray_area_change: () => ({ kind: 'lines', isCut: false, parts: [{ within: null, lines: [line(''), line('one();'), line(''), line('two();'), line('  ')] }, { within: null, lines: [line('')] }] }) });
  await openedPage({ onAnalyze: vi.fn() });
  const rows = [...screen.getByTestId('gray-area-changed-code').querySelectorAll('span.whitespace-pre-wrap')].map((row) => row.textContent);
  expect(rows).toEqual(['one();', ' ', 'two();']);
  press('Ask Claude');
  press(en.seePrompt);
  expect(screen.getByTestId('gray-area-exact-request').textContent).toContain('"lines": "+ \\n+ one();\\n+ \\n+ two();\\n+   \\n+ "');
});
it('says that it saves from the press on Still right', async () => {
  let stands = (_: boolean) => {};
  native({ gray_area_standing: () => new Promise((resolve) => { stands = resolve; }) });
  const view = await openedPage();
  press(en.right);
  expect(screen.getByRole('button', { name: en.right })).toHaveAttribute('aria-busy', 'true');
  expect(await screen.findByRole('button', { name: en.saving })).toBeVisible();
  view.rerender(panel({ reviewing: true }));
  await act(async () => { stands(true); });
  expect(screen.getByRole('button', { name: en.saving })).toBeVisible();
  view.rerender(panel());
  await waitFor(() => expect(screen.getByRole('button', { name: en.right })).not.toHaveAttribute('aria-busy'));
});
it.each([
  ['after the review was read back', false],
  ['while that reading still runs, which the write then ends', true],
])('puts the row back at the press on Undo, %s', async (_, isEarly) => {
  let read: Answers = () => answeredEvidence(snapshot);
  native({ gray_area_evidence: (asked) => read(asked) });
  const view = await openedPage();
  let fail = (_reason: unknown) => {};
  read = isEarly ? () => new Promise((_resolve, reject) => { fail = reject; }) : () => answeredEvidence({ ...snapshot, snapshotId: 'after', drift: [] });
  const reviews = { 'elements/a': { after: 'mark' } };
  press(en.right);
  await act(async () => {});
  view.rerender(panel({ reviews, revision: '2' }));
  await waitFor(() => expect(calls('gray_area_evidence')).toHaveLength(2));
  expect(screen.getByTestId('gray-area-nothing-found')).toBeVisible();
  // The write goes on, and nothing may be read for the row to return.
  read = () => new Promise(() => {});
  view.rerender(panel({ reviewing: true, revision: '2' }));
  expect(screen.getByTestId('gray-area-changed-source')).toBeVisible();
  await act(async () => { fail('scope_changed'); });
  // Written back, the same text is a new file, so what stood before no longer proves itself.
  let stands = false;
  read = () => { stands = true; return answeredEvidence({ ...snapshot, snapshotId: 'undone' }); };
  native({ gray_area_evidence: (asked) => read(asked), gray_area_standing: () => stands });
  view.rerender(panel({ revision: '3' }));
  await waitFor(() => expect(calls('gray_area_evidence')).toHaveLength(3));
  await act(async () => {});
  expect(screen.getByTestId('gray-area-changed-source')).toBeVisible();
  expect(screen.queryByTestId('gray-area-stale')).toBeNull();
});
it('reads back a second review that was written while the first was still read', async () => {
  let read: Answers = () => answeredEvidence(snapshot);
  native({ gray_area_evidence: (asked) => read(asked) });
  const view = await openedPage();
  let fail = (_reason: unknown) => {};
  read = () => new Promise((_resolve, reject) => { fail = reject; });
  const first = { 'elements/b': { after: 'mark' } };
  view.rerender(panel({ reviews: first, revision: '2' }));
  await waitFor(() => expect(calls('gray_area_evidence')).toHaveLength(2));
  view.rerender(panel({ reviews: first, reviewing: true, revision: '2' }));
  read = () => answeredEvidence(snapshot);
  await act(async () => { fail('scope_changed'); });
  view.rerender(panel({ reviews: { ...first, 'elements/c': { after: 'mark' } }, revision: '3' }));
  await waitFor(() => expect(calls('gray_area_evidence')).toHaveLength(3));
  await act(async () => {});
  expect(screen.queryByTestId('gray-area-stale')).toBeNull();
});
it('offers one way to check again when what it found moved on', async () => {
  native({ gray_area_evidence: () => answeredEvidence({ ...snapshot, drift: [] }), gray_area_standing: () => false });
  const view = await checked();
  await screen.findByTestId('gray-area-nothing-found');
  view.rerender(panel({ revision: '2' }));
  await screen.findByTestId('gray-area-stale');
  expect(screen.getAllByRole('button', { name: en.again })).toHaveLength(1);
});

it('checks again at one press, and shows a folder the person has not agreed to first', async () => {
  let source = access.sourcePath;
  let answer: Answers = stop('source-unavailable');
  native({ gray_area_scope: () => ({ ...preview, sourcePath: source }), gray_area_evidence: (asked) => answer(asked) });
  await checked();
  fireEvent.click(await screen.findByRole('button', { name: en.retry }));
  await waitFor(() => expect(calls('gray_area_evidence')).toHaveLength(2));
  answer = () => answeredEvidence({ ...snapshot, drift: [] });
  fireEvent.click(await screen.findByRole('button', { name: en.retry }));
  fireEvent.click(await screen.findByRole('button', { name: en.again }));
  await waitFor(() => expect(calls('gray_area_evidence')).toHaveLength(4));
  source = '/fixture/moved';
  fireEvent.click(await screen.findByRole('button', { name: en.again }));
  expect(await screen.findByRole('button', { name: en.check })).toBeVisible();
  expect(screen.getByTestId('gray-area-scope-preview')).toHaveTextContent('/fixture/moved');
  expect(calls('gray_area_evidence')).toHaveLength(4);
});
it.each<[string, string, Answers]>([
  ['a reader stopped after a minute', en.failure.timeoutHint, stop('reader-timeout')],
  ['a check Atlas stopped waiting for', en.failure.lateHint, () => ({ refused: { code: 'deadline-passed', class: 'not-now', retry: { kind: 'ask' } } })],
])('says what to do after %s, with the press it names', async (_, hint, answer) => {
  native({ gray_area_evidence: answer });
  await checked();
  expect(await screen.findByText(hint)).toBeVisible();
  expect(screen.getByRole('button', { name: en.retry })).toBeEnabled();
});

it.each(['scope-limit', 'scope-invalid', 'reader-timeout'] as const)('offers a narrower choice after %s', async (reason) => {
  native({ gray_area_evidence: stop(reason) });
  const onNarrowScope = vi.fn();
  await checked({ onNarrowScope });
  fireEvent.click(await screen.findByRole('button', { name: en.continuation.chooseScopeAction }));
  expect(onNarrowScope, 'the folder already agreed to goes with the next choice').toHaveBeenCalledExactlyOnceWith(access.sourcePath);
  expect(calls('gray_area_evidence')).toHaveLength(1);
});
it('says no code folder is connected, and reads the one connected there without another press', async () => {
  native({ gray_area_scope: stop('binding-missing') });
  let connected: (rootPath: string) => void = () => {};
  const onStands = vi.fn();
  render(panel({ onStands, connectCode: ({ onConnected }) => { connected = onConnected; return <button type="button">connect here</button>; } }, 'ko'));
  expect(await screen.findByText('Shop의 코드 폴더를 아직 연결하지 않았어요.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'connect here' })).toBeVisible();
  expect(screen.queryByRole('button', { name: ko.retry }), 'trying again changes nothing').toBeNull();
  await waitFor(() => expect(onStands).toHaveBeenLastCalledWith(false));
  native();
  act(() => connected(access.sourcePath));
  expect(await screen.findByTestId('gray-area-changed-source')).toBeVisible();
  await waitFor(() => expect(onStands).toHaveBeenLastCalledWith(true));
});
it('shows the folder first when the one connected is not the one that was pressed', async () => {
  native({ gray_area_scope: stop('source-missing') });
  let connected: (rootPath: string) => void = () => {};
  render(panel({ connectCode: ({ onConnected }) => { connected = onConnected; return null; } }));
  expect(await screen.findByRole('button', { name: en.retry }), 'its drive may be back').toBeEnabled();
  native();
  act(() => connected('/fixture/source/inner'));
  expect(await screen.findByTestId('gray-area-scope-preview')).toHaveTextContent(access.sourcePath);
  expect(calls('gray_area_evidence')).toHaveLength(0);
});
it('reads nothing for a folder connected after the panel closed', async () => {
  native({ gray_area_scope: stop('binding-missing') });
  let connected: (rootPath: string) => void = () => {};
  const connectCode: GrayAreaInspectorProps['connectCode'] = ({ onConnected }) => { connected = onConnected; return null; };
  const view = render(panel({ connectCode }));
  await screen.findByTestId('gray-area-unavailable');
  view.rerender(panel({ connectCode, open: false }));
  native();
  act(() => connected(access.sourcePath));
  expect(calls('gray_area_scope')).toHaveLength(1);
});
it('blames no folder for a reason nobody named', async () => {
  native({ gray_area_scope: refuse('something new: /a/path') });
  render(panel());
  const said = await screen.findByTestId('gray-area-unavailable');
  expect(said).toHaveTextContent(en.failure.unknown);
  expect(said.textContent).not.toMatch(/folder|path/);
});
it('checks a scope chosen again at once, over the folder already agreed to', async () => {
  native();
  render(panel({ selection: { ...selection, agreed: access.sourcePath } }));
  expect(await screen.findByTestId('gray-area-changed-source')).toBeVisible();
});
it.each(Object.entries({ en, ko }))('says that no document names a code location, and checks again once one does, in %s', async (locale, copy) => {
  native({ gray_area_evidence: stop('scope-no-code') });
  render(panel({}, locale));
  await pressCheck(copy.check);
  expect(await screen.findByText(copy.failure.noCode)).toBeVisible();
  native();
  fireEvent.click(screen.getByRole('button', { name: copy.retry }));
  expect(await screen.findByTestId('gray-area-changed-source')).toBeVisible();
});
/** The check as it ends when `coverage` is not what a sound one says; nothing changed, so only this tells the two apart. */
const quiet = (coverage: Partial<GrayAreaSnapshot['coverage']>) => ({ gray_area_evidence: () => answeredEvidence({ ...snapshot, drift: [], coverage: { ...snapshot.coverage, ...coverage } }) });
it.each([
  ['codeWithoutHistory', 'code-without-history', 'not a Git repository'],
  ['documentsWithoutHistory', 'documents-without-history', 'not in a Git repository'],
  ['unread', 'unread', 'could not be read'],
] as const)('never calls it nothing found when the dates were not compared: %s', async (said, dates, reason) => {
  const written = vi.fn(async (_text: string) => {});
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: written } }));
  native(quiet({ dates }));
  await checked();
  const answer = await screen.findByTestId('gray-area-nothing-found');
  expect(answer).toHaveTextContent(en.dates[said]);
  expect(answer).toHaveTextContent('Only looked for relations the documents leave out');
  expect(screen.getByRole('heading')).toHaveTextContent('Changed code could not be compared in Coupon');
  expect(screen.queryByText(/Nothing to look at again/)).toBeNull();
  press(en.evidence);
  press(en.evCopy);
  await waitFor(() => expect(written).toHaveBeenCalled());
  expect(written.mock.calls[0]![0]).toMatch(new RegExp(`compared: no, .*${reason}`));
  vi.unstubAllGlobals();
});
it('says how many concepts had no date, and nothing of dates or limits when all was compared', async () => {
  native(quiet({ undated: 2 }));
  await checked();
  expect(await screen.findByTestId('gray-area-nothing-found')).toHaveTextContent('2 concepts could not be compared');
  cleanup(); forgetGrayArea(selection);
  native(quiet({}));
  await checked();
  const answer = await screen.findByTestId('gray-area-nothing-found');
  expect(answer).toHaveTextContent('Found no code that changed after its document');
  expect(screen.queryByTestId('gray-area-dates')).toBeNull();
  expect(answer).not.toHaveTextContent(en.limited);
});
it('speaks only for the changed code in its title when the import scan did not run', async () => {
  native({ gray_area_evidence: () => answeredEvidence({ ...snapshot, drift: [], coverage: { ...snapshot.coverage, importsAvailable: false } }) });
  await checked();
  expect(await screen.findByTestId('gray-area-nothing-found')).toHaveTextContent(en.scanUnavailable);
  expect(screen.getByRole('heading', { name: 'No changed code to look at again in Coupon' })).toBeVisible();
});
it('says beside its findings that the dates were not compared', async () => {
  native({ gray_area_evidence: () => answeredEvidence({ ...snapshot, drift: [], coverage: { ...snapshot.coverage, dates: 'unread' },
    recordedReads: [{ slug: 'elements/a', kind: 'uncertainty', statement: 'Cuts the spaces.', paths: [], ranges: [] }] }) });
  await checked();
  expect(await screen.findByTestId('gray-area-recorded-gap')).toBeVisible();
  expect(screen.getByTestId('gray-area-dates')).toHaveTextContent(en.dates.unread);
});
it('says how long a check has taken once it is not a short one', () => {
  const words = ((key: string, values?: Record<string, unknown>) => `${key}${values ? JSON.stringify(values) : ''}`) as unknown as Parameters<typeof checkingLabel>[0];
  expect(checkingLabel(words, 2_999)).toBe('checking');
  expect(checkingLabel(words, 6_400)).toContain('checkingFor');
  expect(checkingLabel(words, 6_400)).toContain('6');
});
const broken = [{ slug: 'capabilities/broken', reason: 'missing-uid' as const }];
it('names a document the check left out under its findings, with the way to open it', async () => {
  native({ gray_area_evidence: () => answeredEvidence({ ...snapshot, leftOut: broken }) });
  await checked();
  const notice = await screen.findByTestId('gray-area-left-out');
  expect(notice).toHaveTextContent(`1 document was not comparedcapabilities/broken.md${en.leftWhy.missing}`);
  expect(within(notice).getByRole('link', { name: `${en.openDoc}: capabilities/broken.md` }).getAttribute('href')).toContain('capabilities');
  expect(screen.getByTestId('gray-area-changed-source')).toBeVisible();
});
it.each<[GrayAreaStop, LeftOut[], string]>([
  ['scope-invalid', broken, en.leftBlocked],
  ['reader-refused', [], en.failure.ontology],
  ['vault-limit', [], en.failure.tooLarge],
  ['changed-during-read', [], en.failure.changed],
])('says what stopped the check, not that the code is unreadable: %s', async (reason, leftOut, sentence) => {
  native({ gray_area_evidence: stop(reason, leftOut) });
  await checked();
  const said = await screen.findByTestId('gray-area-unavailable');
  expect(said).toHaveTextContent(sentence);
  expect(said).not.toHaveTextContent(en.failure.code);
});

it('says an answer it cannot show is in the conversation, until the folder’s record of it arrives', async () => {
  native();
  const finding = JSON.stringify(['changed-source', 'elements/a', null, null]);
  const startedAt = Date.parse('2026-12-23T01:00:00.000Z');
  const agent = { label: 'Claude', busy: false, onOpenChat: () => {}, run: { finding, state: 'answered' as const, startedAt, waiting: false, step: null, onStop: null } };
  const answeredAt = (createdAt: string) => history({ ...answerOf(), createdAt });
  const earlier = answeredAt('2026-12-23T00:59:00.000Z');
  const view = await openedPage({ agent, history: earlier });
  expect(screen.getByTestId('gray-area-run')).toHaveTextContent(en.answerInChat);
  expect(screen.queryByTestId('gray-area-answer')).toBeNull();
  view.rerender(panel({ agent, history: answeredAt('2026-12-23T01:00:09.000Z') }));
  await waitFor(() => expect(screen.getByTestId('gray-area-answer')).toHaveTextContent('The first sentence still holds.'));
  expect(screen.queryByTestId('gray-area-run')).toBeNull();
});

it('shows what may be a secret in an answer masked, and sends the answer as it was given', async () => {
  const onAnalyze = vi.fn();
  const answer = 'TOKEN=abc123 stands in the first line.';
  native({ talk_words_shown: () => ({ shown: ['TOKEN=•••• stands in the first line.'] }) });
  await openedPage({ history: history({ ...answerOf(), answer }), onAnalyze });
  const block = screen.getByTestId('gray-area-answer');
  await waitFor(() => expect(block).toHaveTextContent('TOKEN=•••• stands in the first line.'));
  fireEvent.click(within(block).getByRole('button', { name: en.seePrompt }));
  expect(within(block).getByTestId('gray-area-exact-request')).toHaveTextContent('"answer":"TOKEN=•••• stands in the first line."');
  expect(block).toHaveTextContent(en.promptMasked);
  expect(block).not.toHaveTextContent('abc123');
  fireEvent.click(within(block).getByRole('button', { name: talkBox.showOriginal }));
  expect(block).toHaveTextContent('TOKEN=abc123 stands in the first line.');
  // The press is for the answer above: the prompt and its note stay as they were.
  expect(within(block).getByTestId('gray-area-exact-request')).not.toHaveTextContent('abc123');
  expect(block).toHaveTextContent(en.promptMasked);
  fireEvent.click(within(block).getByRole('button', { name: en.askFix }));
  await waitFor(() => expect(onAnalyze).toHaveBeenCalledWith(expect.stringContaining('abc123'), expect.anything(), expect.anything(), expect.anything(), expect.anything()));
});

it('opens the whole answer where no mask could be made', async () => {
  native({ talk_words_shown: () => { throw new Error('no such operation'); } });
  await openedPage({ history: history({ ...answerOf(), answer: 'The first sentence holds.\n\nThe second does not.' }) });
  const block = screen.getByTestId('gray-area-answer');
  await waitFor(() => expect(block).toHaveTextContent('••••'));
  expect(block).not.toHaveTextContent('The first sentence');
  fireEvent.click(within(block).getByRole('button', { name: talkBox.showOriginal }));
  expect(block).toHaveTextContent('The first sentence holds.');
  fireEvent.click(within(block).getByRole('button', { name: en.moreAnswer }));
  expect(block).toHaveTextContent('The second does not.');
});

it('offers no second question while the agent works on another finding', async () => {
  native();
  const run = { finding: 'another', state: 'running' as const, startedAt: Date.now(), waiting: false, step: null, onStop: null };
  await openedPage({ onAnalyze: vi.fn(), agent: { label: 'Claude', busy: false, run, onOpenChat: () => {} } });
  press('Ask Claude');
  expect(screen.getByText(en.continuation.busy)).toBeVisible();
  expect(screen.queryByRole('button', { name: en.send })).toBeNull();
});

it('says a stopped question was answered once the folder has its answer', async () => {
  native();
  const finding = JSON.stringify(['changed-source', 'elements/a', null, null]);
  const run = { finding, state: 'stopped' as const, startedAt: Date.parse('2026-12-22T00:00:00.000Z'), waiting: false, step: null, onStop: null };
  await openedPage({ agent: { label: 'Claude', busy: false, run, onOpenChat: () => {} }, history: history(answerOf()) });
  expect(screen.getByTestId('gray-area-answer')).toHaveTextContent('The first sentence still holds.');
  cleanup();
  forgetGrayArea(selection);
  // What a stopped turn had said is recorded too, and is no answer.
  await openedPage({ agent: { label: 'Claude', busy: false, run, onOpenChat: () => {} }, history: history(answerOf({ outcome: 'cancelled' })) });
  expect(screen.getByTestId('gray-area-run')).toHaveAttribute('data-state', 'stopped');
});
it('keeps a running question and its Stop when a document changes', async () => {
  let stands = true;
  native({ gray_area_standing: () => stands });
  const finding = JSON.stringify(['changed-source', 'elements/a', null, null]);
  const run = { finding, state: 'running' as const, startedAt: Date.now(), waiting: false, step: null, onStop: () => {} };
  const agent = { label: 'Claude', busy: false, run, onOpenChat: () => {} };
  const view = await openedPage({ agent });
  stands = false;
  view.rerender(panel({ agent, revision: '2' }));
  await screen.findByTestId('gray-area-stale');
  expect(screen.getByRole('button', { name: en.stop })).toBeVisible();
  expect(screen.getByRole('button', { name: en.openChat })).toBeVisible();
  expect(screen.queryByRole('button', { name: en.right })).toBeNull();
});
it('puts no draft in the conversation while the agent works on another finding', async () => {
  native();
  const run = { finding: 'another', state: 'running' as const, startedAt: Date.now(), waiting: false, step: null, onStop: null };
  await openedPage({ onAnalyze: vi.fn(), onPrepare: vi.fn(), agent: { label: 'Claude', busy: false, run, onOpenChat: () => {} } });
  press('Ask Claude');
  press(en.seePrompt);
  expect(screen.queryByRole('button', { name: en.prepare })).toBeNull();
});
it('takes no Still right before the changed lines are on screen', async () => {
  let arrive = (_: ChangeRead) => {};
  native({ gray_area_change: () => new Promise((resolve) => { arrive = resolve; }) });
  const onStillRight = vi.fn();
  await checked({ onStillRight });
  fireEvent.click(await screen.findByTestId('gray-area-changed-source'));
  // The sentence and the file stand there while Git is asked.
  expect(screen.getByText('Cuts the spaces. Nothing else.')).toBeVisible();
  expect(screen.getByText('a.ts')).toBeVisible();
  expect(screen.getByText(en.codeReading)).toBeVisible();
  expect(screen.getByRole('button', { name: en.right })).toBeDisabled();
  await act(async () => { arrive({ kind: 'no-lines' }); });
  press(en.right);
  await waitFor(() => expect(onStillRight).toHaveBeenCalledOnce());
});
it('closed, reads the code no more and brings nothing of its check back', async () => {
  native({ gray_area_standing: () => false });
  const view = await openedPage({ reviews: { 'elements/a': { after: 'mark' } } });
  forgetGrayArea(selection);
  view.rerender(panel({ open: false }));
  const asked = calls('gray_area_standing').length;
  for (const revision of ['2', '3']) {
    view.rerender(panel({ open: false, revision }));
    await act(async () => {});
  }
  expect(calls('gray_area_standing')).toHaveLength(asked);
  expect(calls('gray_area_evidence')).toHaveLength(1);
  expect(readArrivalMemory(checkMemoryKey(selection))).toBeUndefined();
});
it('once out of date, waits for the person to check again', async () => {
  native({ gray_area_standing: () => false });
  const view = await openedPage();
  view.rerender(panel({ revision: '2' }));
  await screen.findByTestId('gray-area-stale');
  const asked = calls('gray_area_standing').length;
  view.rerender(panel({ revision: '3' }));
  await act(async () => {});
  expect(calls('gray_area_standing')).toHaveLength(asked);
});
it.each([
  ['withheld', () => ({ kind: 'withheld' })],
  ['unread', () => Promise.reject(new Error('git'))],
] satisfies [string, OperationFakes['gray_area_change']][])('shows and sends nothing of a file whose change is %s', async (_, answer) => {
  const witness = { path: 'src/a.ts', status: 'read' as const, text: 'const KEY = "sk-secret";', actualRange: { startLine: 1, endLine: 1 }, fullFileSha256: 'a' };
  native({ gray_area_evidence: () => answeredEvidence({ ...snapshot, witnesses: [witness] }), gray_area_change: answer });
  await checked({ onAnalyze: vi.fn() });
  fireEvent.click(await screen.findByTestId('gray-area-changed-source'));
  expect(await screen.findByText(en.codeWithheld)).toBeVisible();
  expect(screen.queryByTestId('gray-area-source-excerpt')).toBeNull();
  press('Ask Claude');
  expect(screen.getByText(/^Sends this document and the related documents to Claude\./)).toBeVisible();
  press(en.seePrompt);
  expect(screen.getByTestId('gray-area-exact-request')).not.toHaveTextContent('sk-secret');
  expect(screen.getByTestId('gray-area-exact-request')).toHaveTextContent('"linesWithheld": true');
});
it.each(['missing-link', 'recorded-gap'] as const)('reads a file\'s change before its text is shown or sent from a %s finding', async (kind) => {
  const read = (path: string, text: string) => ({ path, status: 'read' as const, text, actualRange: { startLine: 1, endLine: 1 }, fullFileSha256: path });
  let answer = (_: ChangeRead) => {};
  native({
    gray_area_evidence: () => answeredEvidence({
      ...snapshot,
      witnesses: [read('src/a.ts', 'const KEY = "sk-secret";')],
      ...(kind === 'missing-link'
        ? { nodes: [...snapshot.nodes, { ...snapshot.nodes[0], uid: 'b', slug: 'elements/b', path: 'src/b.ts' }], imports: [{ from: 'src/a.ts', to: 'src/b.ts', kind: 'static', sourceRole: 'production', importUsage: 'value' }], edges: [] }
        : {
          nodes: snapshot.nodes.map((node, at) => at === 0 ? { ...node, body: '## Uncertainty\n- src/a.ts was not read.' } : node),
          recordedReads: [{ slug: snapshot.nodes[0].slug, kind: 'unread-file', statement: 'src/a.ts was not read.', paths: ['src/a.ts'], ranges: [] }],
        }),
    }),
    gray_area_change: () => new Promise((resolve) => { answer = resolve; }),
  });
  await checked({ onAnalyze: vi.fn() });
  fireEvent.click(await screen.findByTestId(`gray-area-${kind}`));
  press('Ask Claude');
  expect(screen.queryByText('sk-secret', { exact: false })).toBeNull();
  press(en.seePrompt);
  expect(screen.queryByTestId('gray-area-exact-request')).toBeNull();
  answer({ kind: 'withheld' });
  expect(await screen.findByTestId('gray-area-exact-request')).not.toHaveTextContent('sk-secret');
  expect(screen.queryByTestId('gray-area-source-excerpt')).toBeNull();
});

it.each<[number, number, string[]]>([
  [2, 0, ['2 earlier analyses were written by a newer Atlas, so a match may be missing here.']],
  [1, 1, [en.continuation.historyLimited, '1 earlier analysis was written by a newer Atlas, so a match may be missing here.']],
  [0, 0, []],
])('says what of the archive was not told: %i newer, %i damaged', async (newer, damaged, sentences) => {
  native();
  await checked({ history: { kind: 'read', runs: [], hasOlder: false, newer, damaged } });
  await screen.findByTestId('gray-area-changed-source');
  for (const sentence of sentences) expect(screen.getByText(sentence)).toBeVisible();
  expect(screen.queryAllByText(/^Some history was not read|written by a newer Atlas/)).toHaveLength(sentences.length);
});
