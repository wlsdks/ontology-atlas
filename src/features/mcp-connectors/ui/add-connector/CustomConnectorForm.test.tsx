/** The by-hand form refuses a hidden character in what runs, as an install link does. */
import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import { EMPTY_PREFILL } from '../../model/connector-draft';
import { CustomConnectorForm } from './CustomConnectorForm';

const SENTENCE = en.connectors.problem['hidden-character'];

function openForm(transport: 'stdio' | 'http') {
  const onAdd = vi.fn();
  render(
    <IntlProvider locale="en" messages={en}>
      <CustomConnectorForm prefill={{ ...EMPTY_PREFILL, transport }} runtimes={[]} onAdd={onAdd} testIdPrefix="c" />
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

  it('takes a name the person writes with a joined emoji', () => {
    const { type, add } = openForm('stdio');
    type('name', '\u{1F468}\u200D\u{1F4BB} tools');
    type('command', '/bin/npx');
    expect(add()).toBeEnabled();
  });
});
