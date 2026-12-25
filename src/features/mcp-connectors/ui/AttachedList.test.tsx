import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import * as fc from 'fast-check';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it } from 'vitest';

import { createConnectorStore } from '@/shared/lib/connectors/connector-store';
import { HIDDEN_IN_CONNECTOR_TEXT } from '@/shared/lib/connectors/connector-hidden-character';
import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import { connectorsText } from '@/tests/helpers/fake-connectors-vault';
import en from '@/messages/en.json';

import { AttachedList } from './AttachedList';

/** As the app tells the row. */
async function told(row: object): Promise<ConnectorRecord[]> {
  const text = JSON.stringify({ version: 1, connectors: [row] });
  return (await createConnectorStore(connectorsText(() => text, () => undefined)).read()).connectors;
}

const list = (connectors: ConnectorRecord[]) => (
  <IntlProvider locale="en" messages={en}>
    <AttachedList
      connectors={connectors}
      status="ready"
      registeredNames={new Set()}
      onRename={() => {}}
      onChangeLine={() => {}}
      keychain={new Map([['connector:c1:KEPT', 'stored']])}
      isOnHere={() => false}
      allowedHere={() => false}
      waitingHere={new Set(connectors.filter(({ enabled }) => enabled))}
      changedSinceAllowed={new Set()}
      onToggle={() => undefined}
      onAllow={() => undefined}
      onOpenDetail={() => undefined}
      testIdPrefix="c"
    />
  </IntlProvider>
);

/** What a person reads of the row, each mark put back as the character it stands for. */
const read = () => screen.getByTestId('c-item').textContent
  .replaceAll('⟦U+000A⟧\n', '⟦U+000A⟧')
  .replace(/⟦U\+([0-9A-F]+)⟧/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)));

/** Allow, or the switch, which allows too. */
const canPress = () => [screen.queryByTestId('c-item-allow'), screen.getByRole('checkbox')]
  .some((control) => control !== null && !control.hasAttribute('disabled'));

afterEach(cleanup);

const variable = fc.record({
  name: fc.constantFrom('NODE_OPTIONS', 'GH_PAT', 'BASH_ENV', 'LD_PRELOAD', 'LOG_LEVEL', 'X-Extra', 'A\u200bB'),
  value: fc.oneof(
    fc.constantFrom(
      'COOKIE=1 /tmp/x', '/tmp/TOKEN=/../x', 'eyJ/../..', '--require /tmp/TOKEN=/../x.js', 'https://a:b@c/../x@d/e',
      'x'.repeat(5000), 'a\nb', 'a   b\u202e', '/tmp/password:/evil.sh', 'eyJ/../../tmp/evil.so', 'a\u00a0b\ufffc\u3000',
    ),
    fc.array(fc.constantFrom('--token=', '/tmp/x', ' ', ';', '"', '$(x)', 'COOKIE=', 'eyJ', '\u200b', '\n', '••••', '@'), { maxLength: 8 })
      .map((parts) => parts.join('')),
  ),
});
const server = fc.record({
  transport: fc.constantFrom('stdio', 'http'),
  args: fc.array(fc.constantFrom('-y', '--token=abc', 'a  b', '\u202e', ' '), { maxLength: 3 }),
  env: fc.array(variable, { maxLength: 3 }),
  headers: fc.array(variable, { maxLength: 3 }),
  enabled: fc.boolean(),
}).map((made) => ({
  ...made, id: 'c1', name: 'n', command: '/bin/x', url: 'https://mcp.example/v1?token=abc',
  env: [...made.env, { name: 'KEPT', secretRef: 'connector:c1:KEPT' }],
}));

describe('nothing that is hidden can be allowed', () => {
  it('shows every byte that will be used whenever a server can be switched on', async () => {
    let consented = 0;
    await fc.assert(fc.asyncProperty(server, async (row) => {
      cleanup();
      render(list(await told(row)));
      const used = row.transport === 'http'
        ? [row.url, ...row.headers.map(({ name, value }) => `${name}=${value}`)]
        : [[row.command, ...row.args].join(' '), ...row.env.flatMap((one) => ('value' in one ? [`${one.name}=${one.value}`] : []))];
      const check = () => {
        if (!canPress()) return false;
        const text = read();
        for (const part of used) expect(text).toContain(part);
        expect(screen.getByTestId('c-item').textContent.replaceAll('\n', '')).not.toMatch(HIDDEN_IN_CONNECTOR_TEXT);
        consented += 1;
        return true;
      };
      if (!check()) {
        fireEvent.click(screen.getAllByTestId('c-item-show')[0]!);
        expect(check()).toBe(true);
      }
    }), { numRuns: 150 });
    expect(consented).toBeGreaterThan(0);
  });

  const row = { id: 'c1', name: 'n', transport: 'stdio', command: '/bin/x', args: [], headers: [], enabled: true };

  it('hides a value again when the server is no longer the one that was shown', async () => {
    const one = await told({ ...row, env: [{ name: 'GH_PAT', value: 'first' }] });
    const { rerender } = render(list(one));
    expect(screen.getByTestId('c-item-allow')).toBeDisabled();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByTestId('c-item-show-first')).toHaveTextContent(en.connectors.showFirst);
    fireEvent.click(screen.getByTestId('c-item-show'));
    expect(screen.getByTestId('c-item-allow')).toBeEnabled();
    expect(read()).toContain('GH_PAT=first');
    rerender(list(await told({ ...row, env: [{ name: 'GH_PAT', value: 'second' }] })));
    expect(screen.getByTestId('c-item-allow')).toBeDisabled();
    expect(read()).not.toContain('second');
  });

  it.each([['BASH_ENV', '/tmp/password:/evil.sh'], ['LD_PRELOAD', 'eyJ/../../tmp/evil.so']])('allows %s only with its whole value shown', async (name, value) => {
    render(list(await told({ ...row, env: [{ name, value }] })));
    if (!canPress()) fireEvent.click(screen.getByTestId('c-item-show'));
    expect(canPress()).toBe(true);
    expect(read()).toContain(`${name}=${value}`);
  });

  it('marks what is blank in the name', async () => {
    render(list(await told({ ...row, name: `a${'\u00a0'.repeat(3)}b`, env: [] })));
    expect(screen.getByTestId('c-item').textContent).toContain('a⟦U+00A0⟧⟦U+00A0⟧⟦U+00A0⟧b');
  });

  it('shows a long value in a box that scrolls, with its length', async () => {
    render(list(await told({ ...row, env: [{ name: 'SETTINGS', value: 'x'.repeat(5000) }] })));
    const passes = within(screen.getByTestId('c-item-waiting-passes'));
    expect(passes.getByRole('group')).toHaveAttribute('tabindex', '0');
    expect(passes.getByText('5,000 characters')).toBeInTheDocument();
    expect(read()).toContain(`SETTINGS=${'x'.repeat(5000)}`);
    expect(screen.getByTestId('c-item-allow')).toBeEnabled();
  });
});
