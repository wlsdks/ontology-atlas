import { fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn(), info: vi.fn(), warning: vi.fn() }, Toaster: () => null }));
import messages from '../../../../messages/en.json';
import type { AnalysisRun } from '@/entities/analysis-record';
import type { AnalysisSaveState } from '@/features/acp-session';

const archive = vi.hoisted(() => ({ append: vi.fn() }));
vi.mock('@/entities/analysis-record', async (original) => ({ ...await original<object>(), appendAnalysisRecord: archive.append, analysisArchiveWritable: () => true }));
const saved = vi.hoisted(() => ({ file: vi.fn(async (_title: string, file: { fileName: string; text: string }) => file.fileName) }));
vi.mock('@/shared/lib/desktop-shell/tauri-save-text-file', () => ({ saveTextFile: saved.file }));
import { serializeAnalysisRecord } from '@/entities/analysis-record';
import { toast as sonnerToast } from 'sonner';
import { AnalysisWorkbench } from './AnalysisWorkbench';

const handle = {} as FileSystemDirectoryHandle;
const context = { handle, writable: true };
const record = {
  schema: 'atlas-analysis/v1', recordType: 'run', id: '95f4ba81-41f7-483b-a617-2a4be815be32', createdAt: '2026-09-05T08:00:00.000Z', mode: 'meaning',
  scope: { projectSlug: null, projectUid: null, targetSlugs: [], profileSlug: null },
  request: { id: 'u-1', text: 'Look into this question.', parentRunId: null },
  origin: { surface: 'map', runtimeId: 'test', sessionId: 's-1', userEventId: 'u-1', answerEventId: 'a-1', startedAt: '2026-09-05T07:59:00.000Z', stopReason: 'end_turn', outcome: 'completed' },
  basis: { graphHash: `sha256:${'a'.repeat(64)}`, profileHash: null, sourceFingerprint: null, documents: [] },
  evidence: [], observations: [], profileSnapshot: null, toolReads: [], sourceAccess: 'atlas-only',
  qualification: { status: 'unverified', reasons: [] }, answer: 'An answer.', findings: [],
} satisfies AnalysisRun;
beforeEach(() => { vi.clearAllMocks(); });

function wrapper(children: React.ReactNode) { return <IntlProvider locale="en" messages={messages}>{children}</IntlProvider>; }
describe('map dock conversation frame', () => {
  it('returns to the named door instead of a route container on unmount', async () => {
    const route = document.createElement('main'); route.tabIndex = -1;
    const opener = document.createElement('button'); opener.id = 'workbench-test-door';
    document.body.append(route, opener); route.focus();
    const view = render(wrapper(<AnalysisWorkbench context={context} contextLabel="Project" open returnFocusSelector="#workbench-test-door" onClose={() => {}} />));
    expect(screen.getByTestId('analysis-workbench-close')).toHaveFocus();
    view.unmount();
    route.focus();
    await waitFor(() => expect(opener).toHaveFocus());
    route.remove(); opener.remove();
  });
  it('puts the cursor in the message box once it takes text, and leaves it to the person after their next key', async () => {
    const box = (disabled: boolean) => <div data-acp-composer><textarea data-testid="message-box" disabled={disabled} /></div>;
    const frame = (conversation?: React.ReactNode) => wrapper(<AnalysisWorkbench context={context} contextLabel="Project" open conversation={conversation} onClose={() => {}} />);
    const view = render(frame());
    expect(screen.getByTestId('analysis-workbench-close')).toHaveFocus();
    view.rerender(frame(box(true)));
    expect(screen.getByTestId('analysis-workbench-close')).toHaveFocus();
    view.rerender(frame(box(false)));
    await waitFor(() => expect(screen.getByTestId('message-box')).toHaveFocus());
    view.unmount();

    const again = render(frame());
    fireEvent.keyDown(window, { key: 'Tab' });
    again.rerender(frame(box(false)));
    await Promise.resolve();
    expect(screen.getByTestId('analysis-workbench-close')).toHaveFocus();
  });
  it('keeps focus where it is when the panel comes back on its own', () => {
    render(wrapper(<AnalysisWorkbench context={context} contextLabel="Project" open takesFocusOnOpen={false} onClose={() => {}} />));
    expect(screen.getByTestId('analysis-workbench-close')).not.toHaveFocus();
  });
  it('draws the conversation alone, under its subject, with no tab strip', () => {
    render(wrapper(<AnalysisWorkbench context={context} contextLabel="Refund" conversationLabel="Retry dispatch" open conversation={<div>Live conversation</div>} onClose={() => {}} />));
    expect(screen.getByText('Live conversation')).toBeVisible();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Retry dispatch');
    expect(screen.getByTestId('analysis-workbench-eyebrow')).toHaveTextContent(messages.analysisWorkbench.conversationTitle);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument();
  });
  it("names the selection's kind in place of the plain eyebrow", () => {
    render(wrapper(<AnalysisWorkbench context={context} contextLabel="Refund" contextKind="capability" open onClose={() => {}} />));
    const eyebrow = screen.getByTestId('analysis-workbench-eyebrow');
    expect(eyebrow).toHaveTextContent(messages.kinds.capability);
    expect(eyebrow).not.toHaveTextContent(messages.analysisWorkbench.conversationTitle);
  });
  it('closes on Escape and says which thing the close button closes', () => {
    const onClose = vi.fn();
    render(wrapper(<AnalysisWorkbench context={context} contextLabel="Refund" open onClose={onClose} />));
    expect(screen.getByRole('button', { name: messages.analysisWorkbench.closeConversation })).toBeVisible();
    fireEvent.keyDown(screen.getByTestId('analysis-workbench'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('stays open when something inside already claimed Escape, as a composer holding a draft does', () => {
    const onClose = vi.fn();
    render(wrapper(<AnalysisWorkbench context={context} contextLabel="Refund" open onClose={onClose}
      conversation={<textarea data-testid="claiming-box" onKeyDown={(event) => { if (event.key === 'Escape') event.preventDefault(); }} />} />));
    fireEvent.keyDown(screen.getByTestId('claiming-box'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
  it('announces a saved record once, even when the workbench remounts with the same save state', () => {
    const state = { status: 'saved' as const, id: '2b5f1c3e-7a44-4d9b-9c1e-0f5a6b7c8d9e', handle, record: null, error: null };
    const props = { context, contextLabel: 'Refund', open: true, onClose: () => {}, capture: { state, setState: vi.fn() } };
    const first = render(wrapper(<AnalysisWorkbench {...props} />));
    expect(sonnerToast.success).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('analysis-workbench-save')).not.toBeInTheDocument();
    first.unmount();
    render(wrapper(<AnalysisWorkbench {...props} />));
    expect(sonnerToast.success).toHaveBeenCalledTimes(1);
  });
  it('retries a failed save into the captured folder and marks it saved', async () => {
    archive.append.mockResolvedValue({ created: true });
    const setState = vi.fn();
    const state: AnalysisSaveState = { status: 'error', id: record.id, handle, record, error: 'disk full' };
    render(wrapper(<AnalysisWorkbench context={context} contextLabel="Refund" open onClose={() => {}} capture={{ state, setState }} />));
    expect(screen.getByTestId('analysis-workbench-save')).toHaveTextContent(messages.analysisWorkbench.save.error);
    expect(screen.getByRole('button', { name: messages.analysisWorkbench.export })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: messages.analysisWorkbench.retrySave }));
    await waitFor(() => expect(setState).toHaveBeenCalledWith({ ...state, status: 'saved', error: null }));
    expect(archive.append).toHaveBeenCalledWith(handle, record, true);
  });
  it('says a failed retry in one sentence and keeps the raw error folded under it', async () => {
    archive.append.mockRejectedValue(new Error('permission revoked'));
    const state: AnalysisSaveState = { status: 'error', id: record.id, handle, record, error: null };
    render(wrapper(<AnalysisWorkbench context={context} contextLabel="Refund" open onClose={() => {}} capture={{ state, setState: vi.fn() }} />));
    fireEvent.click(screen.getByRole('button', { name: messages.analysisWorkbench.retrySave }));
    const failure = await screen.findByTestId('analysis-workbench-error');
    expect(screen.getByRole('alert')).toHaveTextContent(messages.analysisWorkbench.save.error);
    fireEvent.click(within(failure).getByRole('button', { name: messages.acpChat.trouble.details }));
    expect(await within(failure).findByText('permission revoked')).toBeVisible();
  });
  it('offers no retry for a record whose turn left its folder, only the export', () => {
    const mismatched = { ...record, qualification: { status: 'unverified' as const, reasons: ['turn_origin_mismatch'] } };
    const state: AnalysisSaveState = { status: 'error', id: record.id, handle, record: mismatched, error: null };
    render(wrapper(<AnalysisWorkbench context={context} contextLabel="Refund" open onClose={() => {}} capture={{ state, setState: vi.fn() }} />));
    expect(screen.queryByRole('button', { name: messages.analysisWorkbench.retrySave })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: messages.analysisWorkbench.export })).toBeVisible();
  });
  it('saves an answer the folder did not take as a file of its own', async () => {
    const state: AnalysisSaveState = { status: 'error', id: record.id, handle, record, error: null };
    render(wrapper(<AnalysisWorkbench context={context} contextLabel="Refund" open onClose={() => {}} capture={{ state, setState: vi.fn() }} />));
    fireEvent.click(screen.getByRole('button', { name: messages.analysisWorkbench.export }));
    await waitFor(() => expect(sonnerToast.success).toHaveBeenCalled());
    expect(saved.file).toHaveBeenCalledWith(messages.saveTextFile.panelTitle, { fileName: `${record.id}.md`, text: serializeAnalysisRecord(record) });
  });
});
