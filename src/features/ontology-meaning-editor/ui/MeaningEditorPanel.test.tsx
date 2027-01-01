import { act, fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { answerAskedClose, askedClose } from '@/shared/lib/navigation/unsaved-text';

import enMessages from '../../../../messages/en.json';
import koMessages from '../../../../messages/ko.json';
import { MeaningEditorPanel } from './MeaningEditorPanel';

const CANDIDATES = [
  { id: 'capability:mcp-server', slug: 'capabilities/mcp-server', title: 'MCP Server', kind: 'capability', names: ['MCP Server', 'MCP 서버'], domainTitle: 'Agent access' },
  { id: 'element:token-signer', slug: 'elements/token-signer', title: 'Token signer', kind: 'element', names: ['Token signer', '토큰 서명기'], domainTitle: 'Agent access' },
  { id: 'domain:billing', slug: 'domains/billing', title: 'Billing', kind: 'domain', names: ['Billing'] },
  { id: 'capability:contextual-editing', slug: 'capabilities/contextual-editing', title: 'Contextual editing', kind: 'capability' },
];

const WRITTEN: ComponentProps<typeof MeaningEditorPanel>['relations'] = [
  { relation: 'relates', direction: 'out', otherId: 'capability:mcp-server', otherTitle: 'MCP Server', why: 'Both write notes.' },
  { relation: 'dependsOn', direction: 'out', otherId: 'element:token-signer', otherTitle: 'Token signer', why: 'Signs each write.' },
  { relation: 'contains', direction: 'in', otherId: 'domain:billing', otherTitle: 'Billing', why: null },
];

function renderPanel(overrides: Partial<ComponentProps<typeof MeaningEditorPanel>> = {}, locale: 'en' | 'ko' = 'en') {
  const props: ComponentProps<typeof MeaningEditorPanel> = {
    open: true,
    source: {
      id: 'capability:contextual-editing',
      slug: 'capabilities/contextual-editing',
      title: 'Contextual editing',
      kind: 'capability',
      frontmatter: { kind: 'capability' },
    },
    candidates: CANDIDATES,
    relations: [],
    onPreview: vi.fn(),
    onApply: vi.fn().mockResolvedValue(true),
    onClose: vi.fn(),
    ...overrides,
  };
  const panel = (now: Partial<ComponentProps<typeof MeaningEditorPanel>> = {}) => (
    <IntlProvider locale={locale} messages={locale === 'en' ? enMessages : koMessages}>
      <MeaningEditorPanel {...props} {...now} />
    </IntlProvider>
  );
  const { rerender } = render(panel());
  return Object.assign(props, { change: (now: Partial<ComponentProps<typeof MeaningEditorPanel>>) => rerender(panel(now)) });
}

function pickTarget(query: string) {
  const field = screen.getByTestId('meaning-editor-target');
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: query } });
  fireEvent.click(screen.getAllByTestId('meaning-editor-target-option')[0]!);
}

describe('MeaningEditorPanel', () => {
  it('writes a dependency at once on Enter, and only with its reason', async () => {
    const props = renderPanel();
    pickTarget('mcp');
    const why = screen.getByTestId('meaning-editor-why');
    expect(screen.getByTestId('meaning-editor-apply')).toBeDisabled();
    expect(screen.getByText('What breaks in Contextual editing when MCP Server changes?')).toBeInTheDocument();
    fireEvent.change(why, { target: { value: 'Tool calls pass through the server.' } });
    fireEvent.keyDown(why, { key: 'Enter' });
    await waitFor(() => expect(props.onApply).toHaveBeenCalledTimes(1));
    const [request, what, targetTitle] = vi.mocked(props.onApply).mock.calls[0]!;
    expect([what, targetTitle]).toEqual(['added', 'MCP Server']);
    expect(request).toEqual({
      to: { relation: 'dependsOn', target: 'capabilities/mcp-server', targetKind: 'capability' },
      why: 'Tool calls pass through the server.',
    });
  });

  it("keeps the field focused while a target is pressed, so WebKit's blur cannot close the list before the click", () => {
    renderPanel();
    const field = screen.getByTestId('meaning-editor-target');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'mcp' } });
    expect(fireEvent.mouseDown(screen.getAllByTestId('meaning-editor-target-option')[0]!)).toBe(false);
  });
});

describe('picking the connected concept', () => {
  it('shows the concepts at once and keeps them open until one is picked, also while the relation changes', () => {
    renderPanel();
    expect(screen.getAllByTestId('meaning-editor-target-option')).not.toHaveLength(0);
    fireEvent.blur(screen.getByTestId('meaning-editor-target'));
    fireEvent.click(screen.getByTestId('meaning-editor-relation-relates'));
    expect(screen.getAllByTestId('meaning-editor-target-option')).not.toHaveLength(0);

    fireEvent.click(screen.getAllByTestId('meaning-editor-target-option')[0]!);
    expect(screen.queryByTestId('meaning-editor-target-matches')).toBeNull();
    expect(screen.getByTestId('meaning-editor-why')).toHaveFocus();
  });

  it('opens the search on Command K from inside a field', () => {
    const onSearch = vi.fn();
    renderPanel({ onSearch });
    fireEvent.keyDown(screen.getByTestId('meaning-editor-target'), { key: 'k', code: 'KeyK', metaKey: true });
    expect(onSearch).toHaveBeenCalledTimes(1);
  });
});

describe('the list and one relation', () => {
  const rows = () => screen.getAllByTestId('meaning-editor-relation-row');
  const rewritten = WRITTEN.map((row) => (row.why === 'Both write notes.' ? { ...row, why: 'Theirs.' } : row));
  const openNotesRow = () => fireEvent.click(rows().find((row) => row.textContent?.includes('MCP Server'))!);

  it('shows a reason that changed in the document when nobody typed one here', () => {
    const { change } = renderPanel({ relations: WRITTEN });
    openNotesRow();
    change({ relations: rewritten });
    expect(screen.getByTestId('meaning-editor-why')).toHaveValue('Theirs.');
  });

  it('saves a typed reason over a changed one only on the button that says so', async () => {
    const { change, onApply } = renderPanel({ relations: WRITTEN });
    openNotesRow();
    const why = screen.getByTestId('meaning-editor-why');
    fireEvent.change(why, { target: { value: 'Mine.' } });
    change({ relations: rewritten });
    fireEvent.keyDown(why, { key: 'Enter' });
    expect(onApply).not.toHaveBeenCalled();
    const { conflictTakeFile, conflictBackToMine, conflictKeepMine } = enMessages.vaultWidgets.editor;
    fireEvent.click(screen.getByRole('button', { name: conflictTakeFile }));
    expect(why).toHaveValue('Theirs.');
    fireEvent.click(screen.getByRole('button', { name: conflictBackToMine }));
    fireEvent.change(why, { target: { value: 'Mine, again.' } });
    change({ relations: rewritten.map((row) => (row.why === 'Theirs.' ? { ...row, why: 'Theirs, again.' } : row)) });
    fireEvent.click(screen.getByRole('button', { name: conflictKeepMine }));
    await waitFor(() => expect(vi.mocked(onApply).mock.calls.map(([request]) => request.why)).toEqual(['Mine, again.']));
  });
  const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

  it('opens on the list, by which document holds each relation, with no form in it', () => {
    renderPanel({ relations: WRITTEN });
    expect(screen.queryByTestId('meaning-editor-form')).toBeNull();
    expect(screen.getByText('Written in this concept · 2')).toBeInTheDocument();
    expect(screen.getByText('Written in other concepts · 1')).toBeInTheDocument();
    expect(rows()[0]).toHaveAccessibleDescription('Signs each write.');
  });

  it('keeps an unsaved reason through Escape back to the list, and one more Escape asks to leave', async () => {
    const props = renderPanel({ relations: WRITTEN });
    fireEvent.click(rows()[0]!);
    fireEvent.change(screen.getByTestId('meaning-editor-why'), { target: { value: 'Signs and dates each write.' } });
    escape();
    expect(screen.queryByTestId('meaning-editor-form')).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(rows()[0]).toHaveFocus());

    fireEvent.click(rows()[0]!);
    expect(screen.getByTestId('meaning-editor-why')).toHaveValue('Signs and dates each write.');

    escape();
    escape();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(askedClose()).toBe(props.onClose);
    act(() => answerAskedClose(true));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves the list on one Escape with nothing unsaved', () => {
    const props = renderPanel({ relations: WRITTEN });
    escape();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on one Escape when it was opened for one relation', () => {
    const props = renderPanel({ relations: WRITTEN, initialRelation: 'relates', initialTargetId: 'capability:mcp-server', initialWhy: 'Both write notes.' });
    expect(screen.queryByTestId('meaning-editor-back')).toBeNull();
    escape();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('adds the relation it was opened for when nobody has written it, with nothing to cut', async () => {
    const props = renderPanel({ relations: WRITTEN.slice(0, 0), initialRelation: 'relates', initialTargetId: 'capability:mcp-server' });
    expect(screen.getByRole('heading', { name: 'Add a relation' })).toBeInTheDocument();
    expect(screen.queryByTestId('meaning-editor-remove')).toBeNull();
    fireEvent.click(screen.getByTestId('meaning-editor-apply'));
    await waitFor(() => expect(props.onApply).toHaveBeenCalled());
    expect(vi.mocked(props.onApply).mock.calls[0]!.slice(0, 2)).toEqual([
      { to: { relation: 'relates', target: 'capabilities/mcp-server', targetKind: 'capability' }, why: '' },
      'added',
    ]);
  });

  it('takes a relation away and goes back to the list', async () => {
    const props = renderPanel({ relations: WRITTEN });
    fireEvent.click(rows()[1]!);
    fireEvent.click(screen.getByTestId('meaning-editor-remove'));
    await waitFor(() => expect(screen.getByTestId('meaning-editor-relations')).toBeInTheDocument());
    expect(vi.mocked(props.onApply).mock.calls[0]).toEqual([
      { from: { relation: 'relates', target: 'capabilities/mcp-server', targetKind: 'capability' } },
      'removed',
      'MCP Server',
      null,
    ]);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("changes a relation another concept wrote in that concept's document, and stays with this concept", async () => {
    const props = renderPanel({ relations: WRITTEN });
    fireEvent.click(rows()[2]!);
    expect(screen.getByText('Written in Billing')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('meaning-editor-remove'));
    await waitFor(() => expect(screen.getByTestId('meaning-editor-relations')).toBeInTheDocument());
    expect(vi.mocked(props.onApply).mock.calls[0]).toEqual([
      { from: { relation: 'contains', target: 'capabilities/contextual-editing', targetKind: 'capability' } },
      'removed',
      'Contextual editing',
      'domain:billing',
    ]);
  });
});
