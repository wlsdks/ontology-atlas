import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';

import { forgetSecrets, inTurn, ownedSecretNames, ownRefs } from './connector-secrets';

const deletes: string[] = [];
let refuseDelete = false;

vi.mock('@/shared/lib/connectors/tauri-connector-secrets', async () => {
  const actual = await vi.importActual<
    typeof import('@/shared/lib/connectors/tauri-connector-secrets')
  >('@/shared/lib/connectors/tauri-connector-secrets');
  return {
    ...actual,
    connectorSecretDelete: async (reference: string) => {
      if (refuseDelete) throw new Error('keychain refused');
      deletes.push(reference);
      return { secretRef: reference, stored: false, last4: null };
    },
  };
});

const uses = (...places: string[]) => ({ placesNamed: async () => new Set(places), isAllowedElsewhere: () => false });

beforeEach(() => {
  deletes.length = 0;
  refuseDelete = false;
});

const OWN = { name: 'NOTION_TOKEN', secretRef: 'connector:mine:NOTION_TOKEN' };
const OTHERS = { name: 'API_KEY', secretRef: 'connector:someone-else:API_KEY' };
const LITERAL = { name: 'REGION', value: 'eu' };

describe('ownRefs', () => {
  it('keeps only references minted for this connector and this variable name', () => {
    expect(ownRefs('mine', [OWN, OTHERS, LITERAL])).toEqual([OWN.secretRef]);
  });
});

describe('ownedSecretNames', () => {
  it('lists the variable names across env and headers whose token this connector owns', () => {
    const connector: ConnectorRecord = {
      id: 'mine',
      name: 'n',
      transport: 'http',
      url: 'https://a.example/mcp',
      args: [],
      env: [OWN, LITERAL],
      headers: [{ name: 'Authorization', secretRef: 'connector:mine:Authorization' }, OTHERS],
      enabled: false,
    };
    expect(ownedSecretNames(connector)).toEqual(['NOTION_TOKEN', 'Authorization']);
    expect(ownedSecretNames(connector, [{ ...connector, headers: [] }])).toEqual(['Authorization']);
  });
});

describe('forgetSecrets', () => {
  it('deletes only its own tokens, never one a shared row names for another connector', async () => {
    await forgetSecrets('mine', [OWN, OTHERS, LITERAL], uses());
    expect(deletes).toEqual([OWN.secretRef]);
  });

  it('does not stop the removal when the keychain refuses, and names the token it kept', async () => {
    refuseDelete = true;
    await expect(forgetSecrets('mine', [OWN, OTHERS], uses())).resolves.toEqual([OWN.secretRef]);
  });

  it('names nothing when every delete went through', async () => {
    await expect(forgetSecrets('mine', [OWN], uses())).resolves.toEqual([]);
  });

  it('leaves a token the file still names, and says that it kept one when the file cannot be read', async () => {
    await expect(forgetSecrets('mine', [OWN], uses(OWN.secretRef))).resolves.toEqual([]);
    await expect(forgetSecrets('mine', [OWN], { ...uses(), placesNamed: async () => null })).resolves.toEqual([OWN.secretRef]);
    expect(deletes).toEqual([]);
  });
});

describe('inTurn', () => {
  it('runs the presses on one place one after another, past one that failed, and another place at once', async () => {
    const order: string[] = [];
    let finish!: () => void;
    const first = inTurn('a', async () => {
      await new Promise<void>((resolve) => { finish = resolve; });
      order.push('first');
      throw new Error('refused');
    });
    const second = inTurn('a', async () => { order.push('second'); });
    await inTurn('b', async () => { order.push('elsewhere'); });
    finish();
    await expect(first).rejects.toThrow('refused');
    await second;
    expect(order).toEqual(['elsewhere', 'first', 'second']);
  });
});
