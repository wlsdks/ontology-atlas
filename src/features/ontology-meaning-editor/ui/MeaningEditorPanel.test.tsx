import { fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../messages/en.json';
import koMessages from '../../../../messages/ko.json';
import { MeaningEditorPanel } from './MeaningEditorPanel';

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
});
