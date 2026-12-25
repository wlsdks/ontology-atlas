import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createConnectorStore } from '@/shared/lib/connectors/connector-store';
import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import { connectorsText } from '@/tests/helpers/fake-connectors-vault';

import { keepInKeychain, letGoOfKeychain, withVariable, type MovesToken } from './variable-keychain';

const PLACE = 'connector:c1:GH_PAT';
const keychain = new Map<string, string>();
let isDeleteRefused = false;
let allowedElsewhere: string[] = [];

vi.mock('@/shared/lib/connectors/tauri-connector-secrets', async () => ({
  ...(await vi.importActual<object>('@/shared/lib/connectors/tauri-connector-secrets')),
  connectorSecretStatus: async (secretRef: string) => ({ secretRef, stored: keychain.has(secretRef), last4: null }),
  connectorSecretSet: async (secretRef: string, secret: string) => {
    keychain.set(secretRef, secret);
    return { secretRef, stored: true, last4: null };
  },
  connectorSecretDelete: async (secretRef: string, only?: string) => {
    if (isDeleteRefused) throw new Error('keychain locked');
    if (only === undefined || keychain.get(secretRef) === only) keychain.delete(secretRef);
    return { secretRef, stored: keychain.has(secretRef), last4: null };
  },
}));

const typed = { name: 'GH_PAT', value: 'the-old-one' };
const kept = { name: 'GH_PAT', secretRef: PLACE };
const row = (over: object) => ({
  id: 'c1', name: 'one', transport: 'stdio', command: '/bin/one', args: [], env: [], headers: [], enabled: false, ...over,
});
const fileOf = (...rows: object[]) => JSON.stringify({ version: 1, connectors: rows });

/** A folder's file, and as many screens over it as a test opens. */
async function folder(...rows: object[]) {
  const file = { text: fileOf(...rows) };
  const screen = async () => {
    const store = createConnectorStore(connectorsText(() => file.text, (text) => { file.text = text; }));
    const moves: MovesToken = {
      ...store,
      isAllowedElsewhere: (id) => allowedElsewhere.includes(id),
      onEdit: store.edit,
    };
    return { moves, shown: (await store.read()).connectors as ConnectorRecord[] };
  };
  return { file, screen };
}

beforeEach(() => {
  keychain.clear();
  isDeleteRefused = false;
  allowedElsewhere = [];
});

describe('no press loses a token that something still uses', () => {
  it('when two screens move the same value at once', async () => {
    const { file, screen } = await folder(row({ env: [typed] }));
    const [a, b] = [await screen(), await screen()];
    await Promise.all([a, b].map(({ moves, shown }) => keepInKeychain(shown[0]!, 'env', shown[0]!.env[0]!, moves)));
    expect(file.text).toContain(PLACE);
    expect(keychain.get(PLACE)).toBe('the-old-one');
  });

  it('when a save is refused and the file names the place all the same', async () => {
    const { file, screen } = await folder(row({ env: [typed] }));
    const { moves, shown } = await screen();
    // Another window, which wrote the same value and was first to save.
    const onEdit: MovesToken['onEdit'] = async (connector, to) => {
      file.text = fileOf(row({ env: [kept] }));
      return moves.onEdit(connector, to);
    };
    await keepInKeychain(shown[0]!, 'env', shown[0]!.env[0]!, { ...moves, onEdit });
    expect(keychain.get(PLACE)).toBe('the-old-one');
  });

  it('when a save is refused after a newer one was typed', async () => {
    const { file, screen } = await folder(row({ env: [typed] }));
    const { moves, shown } = await screen();
    const onEdit: MovesToken['onEdit'] = async (connector, to) => {
      file.text = fileOf(row({ command: '/bin/theirs', env: [typed] }));
      keychain.set(PLACE, 'newer');
      return moves.onEdit(connector, to);
    };
    await keepInKeychain(shown[0]!, 'env', shown[0]!.env[0]!, { ...moves, onEdit });
    expect(keychain.get(PLACE)).toBe('newer');
  });

  it.each([
    ['another row of the same id', [row({ env: [kept] }), row({ name: 'two', env: [kept] })]],
    ['the other list of its own row', [row({ env: [kept], headers: [kept] })]],
    ['a row nobody can read', [row({ env: [kept] }), { id: 'c1', env: { GH_PAT: { secretRef: PLACE } } }]],
  ])('when it is let go of and %s names it', async (_, rows) => {
    keychain.set(PLACE, 'in-use');
    const { screen } = await folder(...rows);
    const { moves, shown } = await screen();
    expect(await letGoOfKeychain(shown[0]!, 'env', shown[0]!.env[0]!, moves)).toBeNull();
    expect(keychain.get(PLACE)).toBe('in-use');
  });
});

it('puts no reference over a value saved from the same drawing, and takes its token back', async () => {
  const { file, screen } = await folder(row({ env: [{ name: 'REGION', value: 'eu' }] }));
  const { moves, shown } = await screen();
  const newer = { name: 'REGION', value: 'us' };
  await Promise.all([
    moves.onEdit(shown[0]!, withVariable('env', shown[0]!.env[0]!, newer)),
    keepInKeychain(shown[0]!, 'env', shown[0]!.env[0]!, moves),
  ]);
  expect(JSON.parse(file.text).connectors).toMatchObject([{ env: [newer] }]);
  expect(keychain.size).toBe(0);
});

describe('a token another folder on this Mac was allowed to use', () => {
  it('stays when this folder lets go of it', async () => {
    keychain.set(PLACE, 'in-use');
    allowedElsewhere = ['c1'];
    const { file, screen } = await folder(row({ env: [kept] }));
    const { moves, shown } = await screen();
    expect(await letGoOfKeychain(shown[0]!, 'env', shown[0]!.env[0]!, moves)).toBeNull();
    expect(keychain.get(PLACE)).toBe('in-use');
    expect(file.text).not.toContain(PLACE);
  });

  it('is not the one a refused save takes back', async () => {
    allowedElsewhere = ['c1'];
    const { file, screen } = await folder(row({ env: [typed] }));
    const { moves, shown } = await screen();
    const onEdit: MovesToken['onEdit'] = async (connector, to) => {
      file.text = fileOf(row({ command: '/bin/theirs', env: [typed] }));
      return moves.onEdit(connector, to);
    };
    await keepInKeychain(shown[0]!, 'env', shown[0]!.env[0]!, { ...moves, onEdit });
    expect(keychain.size).toBe(0);
  });
});

describe('a token nothing names', () => {
  it('goes when the last variable lets go of it', async () => {
    keychain.set(PLACE, 'in-use');
    const { file, screen } = await folder(row({ env: [kept], headers: [kept] }));
    const first = await screen();
    await letGoOfKeychain(first.shown[0]!, 'env', first.shown[0]!.env[0]!, first.moves);
    const last = await screen();
    await letGoOfKeychain(last.shown[0]!, 'headers', last.shown[0]!.headers[0]!, last.moves);
    expect(keychain.size).toBe(0);
    expect(file.text).not.toContain(PLACE);
  });

  it('gets its reference back when the keychain does not delete it', async () => {
    keychain.set(PLACE, 'in-use');
    isDeleteRefused = true;
    const { file, screen } = await folder(row({ env: [kept] }));
    const { moves, shown } = await screen();
    expect(await letGoOfKeychain(shown[0]!, 'env', shown[0]!.env[0]!, moves)).toBe('keychainRefused');
    expect(file.text).toContain(PLACE);
  });
});
