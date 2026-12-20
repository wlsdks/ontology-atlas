import { fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';


import enMessages from '../../../../messages/en.json';
import koMessages from '../../../../messages/ko.json';
import { MeaningEditorPanel } from './MeaningEditorPanel';

const COPY = enMessages.meaningEditor;

const CANDIDATES = [
  { id: 'capability:mcp-server', slug: 'capabilities/mcp-server', title: 'MCP Server', kind: 'capability', names: ['MCP Server', 'MCP 서버'], domainTitle: 'Agent access' },
  { id: 'element:token-signer', slug: 'elements/token-signer', title: 'Token signer', kind: 'element', names: ['Token signer', '토큰 서명기'], domainTitle: 'Agent access' },
  { id: 'domain:billing', slug: 'domains/billing', title: 'Billing', kind: 'domain', names: ['Billing'] },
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
    onEditIncoming: vi.fn(),
    onRemoveIncoming: vi.fn().mockResolvedValue(undefined),
    onClose: vi.fn(),
    ...overrides,
  };
  render(
    <IntlProvider locale={locale} messages={locale === 'en' ? enMessages : koMessages}>
      <MeaningEditorPanel {...props} />
    </IntlProvider>,
  );
  return props;
}

function pickTarget(query: string) {
  const field = screen.getByTestId('meaning-editor-target');
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: query } });
  fireEvent.click(screen.getAllByTestId('meaning-editor-target-option')[0]!);
}

describe('MeaningEditorPanel', () => {
  it('says what is still missing while a relation cannot be saved, and moves to a dependency\'s reason', () => {
    renderPanel();
    const step = () => screen.getByTestId('meaning-editor-apply').closest('footer');
    expect(step()).toHaveTextContent(COPY.nextTarget);
    pickTarget('mcp');
    expect(step()).toHaveTextContent(COPY.nextWhy);
    expect(screen.getByTestId('meaning-editor-why')).toHaveFocus();
    fireEvent.change(screen.getByTestId('meaning-editor-why'), { target: { value: 'Tool calls pass through it.' } });
    expect(step()).toHaveTextContent(COPY.keysHint);
    expect(screen.getByTestId('meaning-editor-apply')).toBeEnabled();
  });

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

  it('finds a target by its name in either language and says its kind and domain', () => {
    renderPanel();
    const field = screen.getByTestId('meaning-editor-target');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '서명' } });
    const options = screen.getAllByTestId('meaning-editor-target-option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Token signer');
    expect(options[0]).toHaveTextContent('Component · Agent access');
  });

  it("keeps the field focused while a target is pressed, so WebKit's blur cannot close the list before the click", () => {
    renderPanel();
    const field = screen.getByTestId('meaning-editor-target');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'mcp' } });
    expect(fireEvent.mouseDown(screen.getAllByTestId('meaning-editor-target-option')[0]!)).toBe(false);
  });

  it('offers only the targets a relation allows for the kind', () => {
    renderPanel();
    fireEvent.click(screen.getByTestId('meaning-editor-relation-contains'));
    const field = screen.getByTestId('meaning-editor-target');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '' } });
    expect(screen.getAllByTestId('meaning-editor-target-option').map((option) => option.textContent)).toEqual([
      expect.stringContaining('Token signer'),
    ]);
  });

  it('lists declared and incoming relations in plain words, each with edit and remove', async () => {
    const props = renderPanel({
      relations: [
        { relation: 'dependsOn', direction: 'out', otherId: 'capability:mcp-server', otherTitle: 'MCP Server', why: 'Tool calls pass through it.' },
        { relation: 'contains', direction: 'in', otherId: 'domain:billing', otherTitle: 'Billing', why: null },
      ],
    });
    const rows = screen.getAllByTestId('meaning-editor-relation-row');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Depends on MCP Server'),
      expect.stringContaining('Billing contains this'),
    ]);
    fireEvent.click(screen.getAllByTestId('meaning-editor-row-edit')[1]!);
    expect(props.onEditIncoming).toHaveBeenCalledWith(expect.objectContaining({ otherId: 'domain:billing' }));
    fireEvent.click(screen.getAllByTestId('meaning-editor-remove')[1]!);
    await waitFor(() => expect(props.onRemoveIncoming).toHaveBeenCalledTimes(1));
  });

  it('keeps the help lines that name what reads each value', () => {
    renderPanel({}, 'ko');
    expect(screen.getByTestId('meaning-editor-relation-help')).toHaveTextContent(koMessages.meaningEditor.relationHelp);
    expect(screen.getByTestId('meaning-editor-target-help')).toBeInTheDocument();
  });

  it('says so instead of writing when nothing changed', async () => {
    const props = renderPanel({
      source: {
        id: 'capability:contextual-editing',
        slug: 'capabilities/contextual-editing',
        title: 'Contextual editing',
        kind: 'capability',
        frontmatter: { kind: 'capability', relates: ['capabilities/mcp-server'] },
      },
      relations: [{ relation: 'relates', direction: 'out', otherId: 'capability:mcp-server', otherTitle: 'MCP Server', why: null }],
    });
    fireEvent.click(screen.getAllByTestId('meaning-editor-row-edit')[0]!);
    vi.mocked(props.onApply).mockResolvedValue(false);
    fireEvent.click(screen.getByTestId('meaning-editor-apply'));
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.noChanges);
  });
});

describe('removing a relation', () => {
  it('asks for the relation it shows to be taken away', async () => {
    const props = renderPanel({
      relations: [{ relation: 'relates', direction: 'out', otherId: 'capability:mcp-server', otherTitle: 'MCP Server', why: null }],
    });
    fireEvent.click(screen.getByTestId('meaning-editor-remove'));
    await waitFor(() => expect(props.onApply).toHaveBeenCalledTimes(1));
    expect(vi.mocked(props.onApply).mock.calls[0]!.slice(0, 2)).toEqual([
      { from: { relation: 'relates', target: 'capabilities/mcp-server', targetKind: 'capability' } },
      'removed',
    ]);
  });

  it('moves focus to Add when a draft is put away, and into a new relation as it opens', () => {
    renderPanel({
      relations: [{ relation: 'relates', direction: 'out', otherId: 'capability:mcp-server', otherTitle: 'MCP Server', why: null }],
    });
    fireEvent.click(screen.getByRole('button', { name: COPY.cancel }));
    expect(screen.getByTestId('meaning-editor-add')).toHaveFocus();
    fireEvent.click(screen.getByTestId('meaning-editor-add'));
    expect(screen.getByTestId('meaning-editor-target')).toHaveFocus();
  });
});
