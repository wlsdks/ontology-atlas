import { beforeEach, describe, expect, it } from 'vitest';

import { allowConnector, approvesLine, settleConsent } from './connector-consent';
import type { ConnectorRecord } from './connector-record';
import { readMachineApprovals } from './machine-approvals';

const FOLDER = '/Users/probe/own';
const TOKEN = { name: 'Authorization', secretRef: 'connector:c1:Authorization' };

const old: ConnectorRecord = {
  id: 'c1', name: 'notion', transport: 'http', url: 'https://mcp.old.example/mcp',
  args: [], env: [], headers: [TOKEN], enabled: true, line: 'digest-old',
};
const allowed = (row: ConnectorRecord) => approvesLine(readMachineApprovals(), FOLDER, row);

beforeEach(() => window.localStorage.clear());

describe('what a permission becomes when another line takes the place of the one it was for', () => {
  it('goes along with another name', () => {
    allowConnector(FOLDER, old);
    const renamed = { ...old, name: 'billing', line: 'digest-renamed' };
    settleConsent(FOLDER, old, renamed);
    expect([old, renamed].map(allowed)).toEqual([false, true]);
  });

  it.each<[string, Partial<ConnectorRecord>]>([
    ['another address', { url: 'https://mcp.new.example/mcp' }],
    ['another command', { command: '/bin/other' }],
    ['another argument', { args: ['--all'] }],
    ['another value', { env: [{ name: 'REGION', value: 'eu' }] }],
    ['a value in another place', { headers: [{ name: 'Authorization', value: 'plain' }] }],
    ['a token that was typed into the file and is gone', { headers: [{ name: 'Authorization', secretRef: TOKEN.secretRef, secretLiteral: true }] }],
    ['another way to reach it', { transport: 'stdio' }],
  ])('does not go along with %s, also under another name', (_, change) => {
    for (const name of ['notion', 'billing']) {
      allowConnector(FOLDER, old);
      const next = { ...old, ...change, name, line: 'digest-next' };
      settleConsent(FOLDER, old, next);
      expect([old, next].map(allowed), 'nor does the old line keep it').toEqual([false, false]);
      expect(readMachineApprovals().allowed('connector', FOLDER, 'c1'), 'it is known that it was allowed').not.toBeNull();
    }
  });

  it('ends too when it was for a line the folder had changed before this one was changed here', () => {
    allowConnector(FOLDER, old);
    const theirs = { ...old, url: 'https://mcp.theirs.example/mcp', line: 'digest-theirs' };
    settleConsent(FOLDER, theirs, { ...theirs, name: 'billing', line: 'digest-theirs-renamed' });
    expect(allowed(old), 'another name changes nothing of what runs').toBe(true);
    settleConsent(FOLDER, theirs, { ...theirs, url: 'https://mcp.new.example/mcp', line: 'digest-next' });
    expect(allowed(old)).toBe(false);
  });

  it('ends with the row it was for, when another of its id is left', () => {
    allowConnector(FOLDER, old);
    settleConsent(FOLDER, old, null);
    expect(allowed(old)).toBe(false);
  });

  it('is not made from a line that was never allowed', () => {
    settleConsent(FOLDER, old, { ...old, name: 'billing', line: 'digest-renamed' });
    expect(readMachineApprovals().allowed('connector', FOLDER, 'c1')).toBeNull();
  });
});
