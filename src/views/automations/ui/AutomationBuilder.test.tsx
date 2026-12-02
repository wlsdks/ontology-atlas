import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { RoundRecord } from '@/entities/library-round';

import { AutomationBuilder, type AutomationBuilderProps } from './AutomationBuilder';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const builder = en.automations.builder;

function renderBuilder(overrides: Partial<AutomationBuilderProps> = {}) {
  const props: AutomationBuilderProps = {
    lane: 'documents', round: null, allowedHere: true, agentReady: true, inRepository: true,
    connectors: [{ id: 'c1', name: 'slack' }], folders: ['sources', 'wiki'], existingNames: [], running: false, lastFailed: false,
    onSave: vi.fn(async () => true), onClose: vi.fn(), onShowHistory: vi.fn(), ...overrides,
  };
  render(<IntlProvider locale="en" messages={en}><AutomationBuilder {...props} /></IntlProvider>);
  return props;
}

function place(slot: 'do' | 'then', block: string) {
  fireEvent.click(screen.getByTestId(`automation-block-${slot}`));
  if (slot === 'do') fireEvent.click(screen.getByTestId('automation-change-block'));
  fireEvent.click(screen.getByTestId(`automation-pick-${block}`));
}

describe('AutomationBuilder', () => {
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
    expect(screen.getByTestId('automation-widens')).toBeInTheDocument();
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
    const props = renderBuilder({ lane: 'ontology', agentReady: false });
    expect(screen.getByTestId('automation-no-agent')).toHaveTextContent(builder.noAgent);
    expect(within(screen.getByTestId('automation-no-agent')).getByRole('link', { name: en.automations.openAgents })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('automation-save'));
    await waitFor(() => expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ontology' })));
  });

  it('shows no agent warning for a source check that only lists what changed', () => {
    renderBuilder({ lane: 'documents', agentReady: false });
    expect(screen.getByTestId('automation-block-then')).toHaveAttribute('data-block', 'leaveForReview');
    expect(screen.queryByTestId('automation-no-agent')).toBeNull();
  });

  it('asks for a connected service before an import can save', () => {
    renderBuilder({ connectors: [] });
    place('do', 'importService');
    place('then', 'writeDraft');
    expect(screen.getByTestId('automation-problem')).toHaveAttribute('data-problem', 'noService');
    expect(screen.getByTestId('automation-save')).toBeDisabled();
  });

  it('never saves or closes on Enter or Escape while a Hangul syllable is still composing', () => {
    const props = renderBuilder();
    const name = screen.getByTestId('automation-name');
    fireEvent.change(name, { target: { value: '주간 점' } });
    fireEvent.keyDown(name, { key: 'Enter', isComposing: true, keyCode: 229 });
    fireEvent.keyDown(name, { key: 'Escape', isComposing: true, keyCode: 229 });
    expect(props.onSave).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(name).toHaveValue('주간 점');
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
