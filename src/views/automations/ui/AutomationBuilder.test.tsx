import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { RoundRecord } from '@/entities/library-round';
import type { ServiceList } from '../model/usable-services';

import { answerAskedClose, askedClose } from '@/shared/lib/navigation/unsaved-text';

import { AutomationBuilder, type AutomationBuilderProps } from './AutomationBuilder';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const builder = en.automations.builder;
const sheet = en.library.rounds.sheet;

const connected = (...names: string[]): ServiceList => ({ status: 'read', rows: names.map((name, index) => ({ id: `c${index + 1}`, name, here: 'on' })) });

function renderProps(overrides: Partial<AutomationBuilderProps> = {}): AutomationBuilderProps {
  return {
    lane: 'documents', round: null, allowedHere: true, agent: 'ready', agentStarts: 'by-the-clock', inRepository: true,
    services: connected('slack'), folders: ['sources', 'wiki'], existingNames: [], running: false, anyRunning: false, lastFailed: false,
    onSave: vi.fn(async () => true), onClose: vi.fn(), onShowHistory: vi.fn(), ...overrides,
  };
}

function renderBuilder(overrides: Partial<AutomationBuilderProps> = {}) {
  const props = renderProps(overrides);
  render(<IntlProvider locale="en" messages={en}><AutomationBuilder {...props} /></IntlProvider>);
  return props;
}

function place(slot: 'do' | 'then', block: string) {
  fireEvent.click(screen.getByTestId(`automation-block-${slot}`));
  if (slot === 'do') fireEvent.click(screen.getByTestId('automation-change-block'));
  fireEvent.click(screen.getByTestId(`automation-pick-${block}`));
}

describe('AutomationBuilder', () => {
  it('says that only Run now starts what asks the person’s own Claude Code', () => {
    const review: RoundRecord = { id: 'r', kind: 'ontology', name: 'Review', enabled: true, cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z' };
    renderBuilder({ lane: 'ontology', round: review, agentStarts: 'on-a-press' });
    expect(screen.getByTestId('automation-preview')).toHaveTextContent('When you press Run now, the agent reads');
    expect(screen.getByTestId('automation-cost')).toHaveTextContent(builder.costOnPress);
    expect(screen.getByTestId('automation-starts-on-press')).toHaveTextContent(builder.startsOnPress);
    cleanup();
    renderBuilder({ lane: 'ontology', round: review });
    expect(screen.getByTestId('automation-preview')).toHaveTextContent('while Atlas is open, the agent reads');
    expect(screen.queryByTestId('automation-starts-on-press')).toBeNull();
  });

  it('rewrites the sentence when Then changes, and asks this Mac again when an edit lets the check write', () => {
    const check: RoundRecord = { id: 'docs', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'mark',
      cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z', places: [{ kind: 'vault', paths: [] }] };
    renderBuilder({ round: check });
    expect(screen.getByTestId('automation-preview')).toHaveAttribute('data-preview', 'checkSourcesReview');
    expect(screen.getByTestId('automation-save')).toHaveTextContent(en.automations.saveChanges);

    place('then', 'writeDraft');
    expect(screen.getByTestId('automation-preview')).toHaveAttribute('data-preview', 'checkSourcesDraft');
    expect(screen.getByTestId('automation-save')).toHaveTextContent(en.automations.allowAndSave);
    expect(screen.getByTestId('automation-widens')).toHaveTextContent(en.automations.editWidens);
  });

  it('asks this Mac again when an edit turns a flagging source check into an agent review', () => {
    const check: RoundRecord = { id: 'docs', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'mark',
      cadence: { every: 'hour' }, createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2026-09-26T01:00:00Z', places: [{ kind: 'vault', paths: [] }] };
    renderBuilder({ round: check });
    place('do', 'reviewOntology');
    expect(screen.getByTestId('automation-preview')).toHaveAttribute('data-preview', 'reviewOntology');
    expect(screen.getByTestId('automation-save')).toHaveTextContent(en.automations.allowAndSave);
    expect(screen.getByTestId('automation-kind-changes')).toHaveTextContent(builder.kindChanges);
    expect(screen.queryByTestId('automation-widens')).toBeNull();
  });

  it('breaks the connector for a Then that cannot follow, names both blocks and refuses to save, keeping the rest', () => {
    const props = renderBuilder();
    place('then', 'markAccurate');
    expect(screen.getByTestId('automation-connector-1')).toHaveAttribute('data-joint', 'broken');
    expect(screen.getByTestId('automation-connector-0')).toHaveAttribute('data-joint', 'joined');
    const problem = screen.getByTestId('automation-problem');
    expect(problem).toHaveTextContent(builder.block.markAccurate.name);
    expect(problem).toHaveTextContent(builder.block.checkSources.name);
    expect(screen.queryByTestId('automation-preview')).toBeNull();
    expect(screen.getByTestId('automation-save')).toBeDisabled();
    expect(screen.getByTestId('automation-block-do')).toHaveAttribute('data-block', 'checkSources');
    fireEvent.click(screen.getByTestId('automation-save'));
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it('keeps every block and field after a failed write, says nothing changed, and saves on the next press', async () => {
    const onSave = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const props = renderBuilder({ onSave });
    place('do', 'importService');
    place('then', 'writeDraft');
    fireEvent.click(screen.getByTestId('automation-block-do'));
    fireEvent.change(screen.getByTestId('automation-service-location'), { target: { value: '#launch' } });
    fireEvent.change(screen.getByTestId('automation-service-query'), { target: { value: 'release notes' } });

    fireEvent.click(screen.getByTestId('automation-save'));
    expect(await screen.findByTestId('automation-save-failed')).toHaveTextContent(en.automations.saveFailed);
    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('automation-block-do')).toHaveAttribute('data-block', 'importService');
    expect(screen.getByTestId('automation-block-then')).toHaveAttribute('data-block', 'writeDraft');
    expect(screen.getByTestId('automation-service-location')).toHaveValue('#launch');
    expect(screen.getByTestId('automation-service-query')).toHaveValue('release notes');

    fireEvent.click(screen.getByTestId('automation-save'));
    await waitFor(() => expect(props.onClose).toHaveBeenCalledOnce());
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'service', connectorId: 'c1',
      places: [{ kind: 'vault', paths: [] }, { kind: 'service', connectorId: 'c1', connectorName: 'slack', location: '#launch', query: 'release notes' }] }));
  });

  it('warns that runs stop without an agent but still saves, and says nothing for a check that needs none', async () => {
    const props = renderBuilder({ lane: 'ontology', agent: 'none' });
    expect(screen.getByTestId('automation-no-agent')).toHaveTextContent(builder.noAgent);
    expect(within(screen.getByTestId('automation-no-agent')).getByRole('link', { name: en.automations.openAgents })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('automation-save'));
    await waitFor(() => expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ontology' })));
  });

  it('shows no agent warning for a source check that only lists what changed', () => {
    renderBuilder({ lane: 'documents', agent: 'none' });
    expect(screen.getByTestId('automation-block-then')).toHaveAttribute('data-block', 'leaveForReview');
    expect(screen.queryByTestId('automation-no-agent')).toBeNull();
  });

  it('asks for a connected service before an import can save', () => {
    renderBuilder({ services: connected() });
    place('do', 'importService');
    place('then', 'writeDraft');
    expect(screen.getByTestId('automation-problem')).toHaveAttribute('data-problem', 'noService');
    expect(screen.getByTestId('automation-save')).toBeDisabled();
  });

  it.each<[string, ServiceList, string | null, string]>([
    ['is still read', { status: 'reading' }, null, sheet.servicesReading],
    ['could not be read', { status: 'unread' }, builder.invalid.serviceNotReady, sheet.servicesUnread],
    ['holds one not allowed here', { status: 'read', rows: [{ id: 'c1', name: 'slack', here: 'waiting' }] }, builder.invalid.serviceNotReady, sheet.servicesWaiting.replace('{names}', 'Slack')],
    ['holds one switched off', { status: 'read', rows: [{ id: 'c1', name: 'slack', here: 'off' }] }, builder.invalid.serviceNotReady, sheet.servicesOff.replace('{names}', 'Slack')],
    ['holds none', { status: 'read', rows: [] }, builder.invalid.noService, sheet.addNoConnector],
  ])('says why no service can be picked when the list %s', (_when, services, problem, why) => {
    renderBuilder({ services });
    place('do', 'importService');
    place('then', 'writeDraft');
    fireEvent.click(screen.getByTestId('automation-block-do'));
    expect(screen.queryByTestId('automation-problem')?.textContent ?? null).toBe(problem);
    expect(screen.getByTestId('automation-no-services')).toHaveTextContent(why);
    expect(screen.getByTestId('automation-save')).toBeDisabled();
  });

  it('neither closes nor asks to drop the words when Escape ends a Hangul syllable still composing', () => {
    const props = renderBuilder();
    const name = screen.getByTestId('automation-name');
    fireEvent.change(name, { target: { value: '주간 점' } });
    fireEvent.keyDown(name, { key: 'Escape', isComposing: true, keyCode: 229 });
    // Unsaved words make any Escape ask first, so the question is what a missed composition raises.
    expect(askedClose()).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(name).toHaveValue('주간 점');
  });

  it('refuses a recheck outside a Git repository and says why on the problem line, whichever block is open', () => {
    renderBuilder({ lane: 'ontology', inRepository: false });
    place('do', 'recheckConcepts');
    place('then', 'markAccurate');
    expect(screen.getByTestId('automation-inset')).toHaveAttribute('data-inset', 'palette');
    expect(screen.getByTestId('automation-problem')).toHaveTextContent(en.automations.recheck.sheet.noGit);
    expect(screen.getByTestId('automation-save')).toBeDisabled();
  });

  it('names a recheck that marks what still holds, and states its size on the cost line', () => {
    renderBuilder({ lane: 'ontology' });
    place('do', 'recheckConcepts');
    place('then', 'markAccurate');
    expect(screen.getByTestId('automation-preview')).toHaveAttribute('data-preview', 'recheckMark');
    expect(screen.getByTestId('automation-cost')).toHaveTextContent('up to 10 concepts and at most 200 kB of text');
  });

  it('marks the cost line once a schedule reaches 48 agent runs a day', () => {
    const review = (cadence: RoundRecord['cadence']): RoundRecord => ({ id: 'rev', kind: 'ontology', name: 'Source gaps', enabled: true,
      cadence, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T12:00:00Z' });
    const { unmount } = render(<IntlProvider locale="en" messages={en}><AutomationBuilder {...renderProps({ lane: 'ontology', round: review({ everyMinutes: 30 }) })} /></IntlProvider>);
    expect(screen.getByTestId('automation-cost')).toHaveAttribute('data-cost-tone', 'alarming');
    unmount();
    renderBuilder({ lane: 'ontology', round: review({ everyMinutes: 35 }) });
    expect(screen.getByTestId('automation-cost')).toHaveAttribute('data-cost-tone', 'quiet');
  });

  it('names every service an import reads and keeps the extra ones as they are', async () => {
    const both: RoundRecord = { id: 'r-two', name: 'Slack', kind: 'service', cadence: { every: 'hour' }, enabled: true,
      createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T12:00:00Z', onStale: 'redraft', connectorId: 'c1', connectorName: 'slack', query: '', limit: 20,
      places: [{ kind: 'vault', paths: [] }, { kind: 'service', connectorId: 'c1', connectorName: 'slack', location: '#launch' },
        { kind: 'service', connectorId: 'c2', connectorName: 'notion', location: 'Specs' }] };
    const props = renderBuilder({ round: both, services: connected('slack', 'notion') });
    for (const label of ['Slack · #launch', 'Notion · Specs']) {
      expect(screen.getByTestId('automation-preview')).toHaveTextContent(label);
      expect(screen.getByTestId('automation-block-do')).toHaveTextContent(label);
    }
    expect(screen.getByTestId('automation-other-services')).toHaveTextContent('Notion · Specs');
    fireEvent.click(screen.getByTestId('automation-save'));
    await waitFor(() => expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ places: both.places })));
  });

  it('scopes an import to the folders picked in its settings', async () => {
    const props = renderBuilder();
    place('do', 'importService');
    place('then', 'writeDraft');
    fireEvent.click(screen.getByTestId('automation-block-do'));
    fireEvent.click(within(screen.getByTestId('automation-folders')).getByRole('button', { name: sheet.placeWiki }));
    fireEvent.click(screen.getByTestId('automation-save'));
    await waitFor(() => expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ kind: 'service',
      places: [{ kind: 'vault', paths: ['wiki'] }, expect.objectContaining({ kind: 'service', connectorId: 'c1' })] })));
  });

  it('offers no folder of saved answers, and keeps one a stored automation names readable', () => {
    const { unmount } = render(<IntlProvider locale="en" messages={en}><AutomationBuilder {...renderProps({ folders: ['sources', 'wiki', 'wiki/answers', 'wiki/legal'] })} /></IntlProvider>);
    const offered = () => within(screen.getByTestId('automation-folders')).getAllByRole('button').map((row) => row.getAttribute('data-folder'));
    expect(offered()).toEqual([null, 'wiki', 'sources', 'wiki/legal']);
    unmount();
    renderBuilder({ round: { id: 'old', name: 'Answers', kind: 'consistency', cadence: { every: 'hour' }, enabled: true, onStale: 'mark',
      createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T12:00:00Z', places: [{ kind: 'vault', paths: ['wiki/answers'] }] } });
    const stored = within(screen.getByTestId('automation-folders')).getByRole('button', { name: new RegExp(sheet.placeAnswers) });
    expect(stored).toHaveAttribute('aria-pressed', 'true');
    expect(stored).toHaveTextContent(sheet.placeAnswersNote);
    expect(screen.getByTestId('automation-preview')).toHaveTextContent(en.automations.builder.preview.checkSourcesNothing);
  });

  it('names one automation alike in its block and its name field, and says where a run lists what it found', () => {
    renderBuilder();
    expect(screen.getByTestId('automation-name')).toHaveValue(builder.block.checkSources.name);
    expect(screen.getByTestId('automation-block-then')).toHaveTextContent(builder.block.leaveForReview.name);
    place('do', 'checkMap');
    expect(screen.getByTestId('automation-block-then')).toHaveTextContent(builder.block.leaveInReview.name);
    place('do', 'importService');
    expect(screen.getByTestId('automation-name')).toHaveValue('Import from Slack');
  });

  it('asks before Escape or Cancel drops what was set, and closes at once while nothing was', () => {
    const untouched = renderBuilder();
    fireEvent.keyDown(screen.getByTestId('automation-builder'), { key: 'Escape' });
    expect(untouched.onClose).toHaveBeenCalledOnce();
    cleanup();

    const props = renderBuilder();
    fireEvent.change(screen.getByTestId('automation-name'), { target: { value: 'Every morning' } });
    fireEvent.keyDown(screen.getByTestId('automation-builder'), { key: 'Escape' });
    expect(props.onClose).not.toHaveBeenCalled();
    act(() => answerAskedClose(false));
    expect(screen.getByTestId('automation-name')).toHaveValue('Every morning');
    fireEvent.click(screen.getByTestId('automation-cancel'));
    act(() => answerAskedClose(true));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it('says a new source check runs as soon as it is saved, or waits while another run holds the turn', () => {
    const { unmount } = render(<IntlProvider locale="en" messages={en}><AutomationBuilder {...renderProps()} /></IntlProvider>);
    expect(screen.getByTestId('automation-preview')).toHaveTextContent(sheet.readbackNow.trim());
    unmount();
    renderBuilder({ anyRunning: true });
    expect(screen.getByTestId('automation-preview')).toHaveTextContent(sheet.readbackQueued.trim());
  });

  it('draws the run light while the automation runs and points a failed last run to its history', () => {
    const review: RoundRecord = { id: 'rev', kind: 'ontology', name: 'Source gaps', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T12:00:00Z' };
    const props = renderBuilder({ lane: 'ontology', round: review, lastFailed: true });
    expect(screen.queryAllByTestId('automation-run-light')).toHaveLength(0);
    fireEvent.click(within(screen.getByTestId('automation-builder-last-failed')).getByRole('button', { name: en.automations.historyTitle }));
    expect(props.onShowHistory).toHaveBeenCalledOnce();
  });

  it('lights both connectors while a run lasts and says changes apply from the next run', () => {
    const review: RoundRecord = { id: 'rev', kind: 'ontology', name: 'Source gaps', enabled: true,
      cadence: { every: '6h' }, createdAt: '2026-09-20T08:00:00Z', nextDueAt: '2026-09-21T12:00:00Z' };
    renderBuilder({ lane: 'ontology', round: review, running: true });
    expect(screen.getByTestId('automation-builder-running')).toHaveTextContent(builder.running);
    expect(screen.getAllByTestId('automation-run-light')).toHaveLength(2);
  });
});
