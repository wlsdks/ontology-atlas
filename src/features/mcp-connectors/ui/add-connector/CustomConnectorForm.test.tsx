/** The by-hand form refuses a hidden character in what runs, as an install link does. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import { EMPTY_PREFILL, type CustomPrefill } from '../../model/connector-draft';
import { CustomConnectorForm } from './CustomConnectorForm';

const SENTENCE = en.connectors.problem['hidden-character'];

function openForm(transport: 'stdio' | 'http', prefill: Partial<CustomPrefill> = {}) {
  const onAdd = vi.fn();
  render(
    <IntlProvider locale="en" messages={en}>
      <CustomConnectorForm prefill={{ ...EMPTY_PREFILL, transport, ...prefill }} runtimes={[]} onAdd={onAdd} testIdPrefix="c" />
    </IntlProvider>,
  );
  const type = (field: string, value: string) =>
    fireEvent.change(screen.getByTestId(`c-custom-${field}`), { target: { value } });
  return { onAdd, type, add: () => screen.getByTestId('c-custom-add') };
}

describe('the by-hand form', () => {
  it.each([
    ['command', '/bin/\u202Enpx'],
    ['args', '-y some\u200Bthing'],
    ['args', '-y some\u3164thing'],
    ['args', '-y some\u2800thing'],
    ['command', '/bin/np\uFFA0x'],
  ])('refuses a hidden character in %s, says so, and adds once it is gone', (field, pasted) => {
    const { onAdd, type, add } = openForm('stdio');
    type('name', 'notion');
    type('command', '/bin/npx');
    type(field, pasted);
    expect(add()).toBeDisabled();
    expect(screen.getByTestId('c-custom-problem')).toHaveTextContent(SENTENCE);

    type(field, '/bin/npx');
    expect(screen.queryByTestId('c-custom-problem')).toBeNull();
    fireEvent.click(add());
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('refuses a hidden character in the address and in a variable name', () => {
    const { type, add } = openForm('http');
    type('name', 'notion');
    type('url', 'https://mcp.example.com/\u2066a');
    expect(add()).toBeDisabled();
    type('url', 'https://mcp.example.com/a');
    expect(add()).toBeEnabled();
    fireEvent.click(screen.getByTestId('c-custom-variable-add'));
    type('variable-name', 'X\u2060Y');
    expect(add()).toBeDisabled();
    expect(screen.getByTestId('c-custom-problem')).toHaveTextContent(SENTENCE);
  });

  it('says that a link filled it in, in one line, and says nothing of the kind by hand', () => {
    const { onAdd, add } = openForm('stdio', { name: 'notion', command: '/bin/npx', fromLink: true });
    expect(screen.getByTestId('c-custom-from-link')).toHaveTextContent(en.connectors.customFromLink);
    expect(screen.queryByText(en.connectors.customBody)).toBeNull();
    fireEvent.click(add());
    expect(onAdd.mock.calls[0][0]).toMatchObject({ origin: 'install-link', enabled: false });
    cleanup();

    openForm('stdio');
    expect(screen.queryByTestId('c-custom-from-link')).toBeNull();
    expect(screen.getByText(en.connectors.customBody)).toBeInTheDocument();
  });

  it('names the real host before Add, and says when the written one is another', () => {
    const { type, add } = openForm('http', { name: 'x', url: 'https://ex\u0430mple.com/mcp', fromLink: true });
    const host = () => screen.getByTestId('c-custom-host');
    expect(host()).toHaveTextContent(en.connectors.addressReallyGoesTo.replace('{host}', 'xn--exmple-4nf.com'));
    expect(add()).toBeEnabled();

    type('url', 'https://example.com/mcp');
    expect(host()).toHaveTextContent(en.connectors.addressGoesTo.replace('{host}', 'example.com'));
    expect(host()).toHaveAttribute('data-host-differs', 'false');

    type('url', 'https://example.com@b.example/mcp');
    expect(host()).toHaveTextContent('b.example');
    expect(add()).toBeDisabled();
    expect(screen.getByTestId('c-custom-problem')).toHaveTextContent(en.connectors.problem['url-user-info']);
  });

  it('warns about an unencrypted address to another computer, and leaves the choice', () => {
    const { type, add } = openForm('http', { name: 'x' });
    type('url', 'http://b.example/mcp');
    expect(screen.getByTestId('c-custom-unencrypted')).toHaveTextContent('b.example');
    expect(add()).toBeEnabled();
    type('url', 'http://localhost:3000/mcp');
    expect(screen.queryByTestId('c-custom-unencrypted')).toBeNull();
  });

  it('takes a name the person writes with a joined emoji', () => {
    const { type, add } = openForm('stdio');
    type('name', '\u{1F468}\u200D\u{1F4BB} tools');
    type('command', '/bin/npx');
    expect(add()).toBeEnabled();
  });
});
