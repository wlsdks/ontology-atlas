import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createConnectorSetup } from '@/shared/lib/connectors/connector-setup';
import { connectorsText } from '@/tests/helpers/fake-connectors-vault';
import { createConnectorStore } from '@/shared/lib/connectors/connector-store';
import { connectorSecretRef } from '@/shared/lib/connectors/tauri-connector-secrets';

import {
  DEFAULT_IMPORT_LIMIT,
  IMPORT_SERVICES,
  buildImportBrief,
  connectActionLabelKey,
  importConnector,
  isConnectActionDisabled,
  isUnretryableSetupFailure,
  serviceAsk,
  serviceEntry,
  serviceVariant,
  shouldRecheckSetup,
  type ConnectStepState,
  type ImportServiceId,
} from './import-flow';

/** What the keychain was handed, by its reference; it answers as the native side does. */
const keychain = vi.hoisted(() => new Map<string, string>());
vi.mock('@/shared/lib/connectors/tauri-connector-secrets', async (original) => ({
  ...(await original<typeof import('@/shared/lib/connectors/tauri-connector-secrets')>()),
  connectorSecretSet: async (secretRef: string, value: string) => {
    keychain.set(secretRef, value);
    return { secretRef, stored: true, last4: null };
  },
  connectorSecretStatus: async (secretRef: string) => ({ secretRef, stored: keychain.has(secretRef), last4: null }),
}));

beforeEach(() => keychain.clear());

/** The tile the picker shows for `id`. */
const importService = (id: ImportServiceId) => IMPORT_SERVICES.find((service) => service.id === id)!;

/**
 * A person never meets the words MCP, stdio, npx or environment variable, and the row written is
 * exactly what the MCP screen would write.
 */

const secretRef = (id: string, name: string) => `${id}:${name}`;

describe('the tiles', () => {
  it('offers a way out for a service the list does not know, and it is last', () => {
    // Without it the door is a wall for everybody whose service is not one of four.
    expect(IMPORT_SERVICES.at(-1)?.id).toBe('other');
    expect(importService('other').connect).toBe('manual');
    expect(serviceEntry(importService('other'))).toBeNull();
  });

  it('offers no tile that leads to a connection the agent cannot use', () => {
    /* Every remaining tile resolves to a catalogue entry the in-app session can attach. */
    for (const service of IMPORT_SERVICES) {
      if (service.connect === 'manual' || service.connect === 'folder') continue;
      expect(serviceEntry(service)).not.toBeNull();
    }
    expect(IMPORT_SERVICES.map((service) => service.id)).toEqual(['noteVault', 'notion', 'github', 'other']);
  });

  it('asks the one token when a service is a program, and never offers a hosted sign-in', () => {
    /*
     * A tile offers a program with one token, typed once here; the in-app session cannot open a
     * sign-in window.
     */
    const notion = serviceEntry(importService('notion'))!;
    expect(serviceVariant(notion).kind).toBe('local');
    expect(serviceAsk(importService('notion'))).toMatchObject({ kind: 'token', name: 'NOTION_TOKEN' });
    for (const service of IMPORT_SERVICES) {
      expect(serviceAsk(service).kind).not.toBe('browser');
    }
  });

  it('names the one value and where it is issued when a service issues one', () => {
    /* A token ask must carry the page that issues it. */
    for (const service of IMPORT_SERVICES) {
      const ask = serviceAsk(service);
      if (ask.kind !== 'token') continue;
      expect(ask.name).toBeTruthy();
      expect(ask.issueUrl ?? '').toMatch(/^https:\/\//);
    }
  });
});

describe('what it writes into the folder', () => {
  it('writes the same descriptor the MCP screen would, switched off until the token is confirmed', () => {
    const record = importConnector(importService('notion'), { id: 'c1', secretRef })!;
    expect(record).toMatchObject({ transport: 'stdio' });
    expect(record.args.join(' ')).toContain('@notionhq/notion-mcp-server');
    expect(record.env).toEqual([{ name: 'NOTION_TOKEN', secretRef: 'c1:NOTION_TOKEN' }]);
    expect(record.enabled).toBe(false);
    // And the row still says where it came from, so the folder can be read back later.
    expect(record.origin).toBe('library-import:notion');
  });

  it.each(IMPORT_SERVICES.filter((service) => service.connect === 'token').map((service) => service.id))(
    'keeps the token typed for %s in the keychain and out of every write to the folder',
    async (id) => {
      const service = importService(id);
      const ask = serviceAsk(service);
      if (ask.kind !== 'token') throw new Error(`${id} asks for no token`);
      const token = `typed-for-${id}-0123456789`;
      const writes: string[] = [];
      const setup = createConnectorSetup(
        createConnectorStore(connectorsText(() => writes.at(-1) ?? null, (text) => { writes.push(text); })),
        { current: () => true, approved: () => false, approve: () => true },
      );
      const inspection = await setup.inspect((draft) => importConnector(service, { id: draft, secretRef: connectorSecretRef })!, ask.name, () => true);
      if (typeof inspection === 'string') throw new Error(inspection);
      expect(await setup.save(inspection, ask.name, token, () => true, () => {})).toMatchObject({ ok: true });

      const secretRef = connectorSecretRef(inspection.record.id, ask.name);
      expect([...keychain]).toEqual([[secretRef, token]]);
      expect(writes.join('')).not.toContain(token);
      expect(JSON.parse(writes.at(-1)!).connectors[0].env).toEqual([{ name: ask.name, secretRef }]);
    },
  );

  it('has nothing to write for the escape hatch', () => {
    expect(importConnector(importService('other'), { id: 'c1', secretRef })).toBeNull();
  });
});

describe('the brief handed to the agent turn', () => {
  const brief = buildImportBrief({
    serviceLabel: 'Notion',
    connectorName: 'notion',
    folder: 'sources/notion',
    request: { what: 'the API design pages', limit: DEFAULT_IMPORT_LIMIT },
  });

  it('names the connection, the bound, and the one folder anything may be written into', () => {
    /* The brief carries a bound so one turn cannot write a thousand files. */
    expect(brief).toContain('"notion"');
    expect(brief).toContain('at most 20');
    expect(brief).toContain('sources/notion/');
    expect(brief).toContain('the API design pages');
  });

  it('asks to be shown a list and to wait, rather than writing straight away', () => {
    expect(brief).toMatch(/ask me which to bring/i);
    expect(brief).toMatch(/Do not write anything before I answer/i);
  });

  it('forbids everything outside that folder, and the ontology by name', () => {
    expect(brief).toMatch(/Do not create, edit or delete anything outside sources\/notion\//);
    expect(brief).toMatch(/Do not modify the ontology/);
  });

  it('keeps provenance on every file it asks for', () => {
    // A source with no URL and no date is a file nobody can check against its original.
    expect(brief).toContain('source_url');
    expect(brief).toContain('fetched_at');
  });

  it('still bounds a turn when the person typed nothing', () => {
    const blank = buildImportBrief({
      serviceLabel: 'Notion',
      connectorName: 'notion',
      folder: 'sources/notion',
      request: { what: '   ', limit: 5 },
    });
    expect(blank).toContain('at most 5');
    expect(blank).toContain('the documents most worth keeping');
  });
});

describe('when the connect press can act', () => {
  const idle: ConnectStepState = { inspection: null, failed: null, checking: false, pending: false, token: '' };
  const record = importConnector(importService('notion'), { id: 'c1', secretRef })!;
  const inspected = (hasSecret: boolean, existing = false) => ({ ...idle, inspection: { record, existing, hasSecret } });

  it('treats a conflict, a stopped setup and a missing runtime as not worth retrying', () => {
    expect(['setupConflict', 'setupStopped', 'setupRuntimeUnavailable'].map((failed) => isUnretryableSetupFailure(failed as never))).toEqual([true, true, true]);
    expect(isUnretryableSetupFailure('connectFailed')).toBe(false);
    expect(isUnretryableSetupFailure('setupFolderUnavailable')).toBe(false);
    expect(isUnretryableSetupFailure(null)).toBe(false);
  });

  it('runs the check again only after a failure that a second look could clear', () => {
    expect(shouldRecheckSetup({ ...idle, failed: 'setupFolderUnavailable' })).toBe(true);
    expect(shouldRecheckSetup({ ...idle, failed: 'setupConflict' })).toBe(false);
    expect(shouldRecheckSetup({ ...idle, failed: 'setupFolderUnavailable', checking: true })).toBe(false);
    expect(shouldRecheckSetup({ ...inspected(false), failed: 'connectFailed' })).toBe(false);
    expect(shouldRecheckSetup(idle)).toBe(false);
  });

  it('stays disabled until something was inspected, and until a new setup has a token', () => {
    expect(isConnectActionDisabled(idle)).toBe(true);
    expect(isConnectActionDisabled({ ...idle, failed: 'setupFolderUnavailable' })).toBe(false);
    expect(isConnectActionDisabled(inspected(false))).toBe(true);
    expect(isConnectActionDisabled({ ...inspected(false), token: '   ' })).toBe(true);
    expect(isConnectActionDisabled({ ...inspected(false), token: 'ntn_x' })).toBe(false);
    expect(isConnectActionDisabled(inspected(true))).toBe(false);
  });

  it('stays disabled while checking, saving, or after a failure no retry can clear', () => {
    expect(isConnectActionDisabled({ ...inspected(true), checking: true })).toBe(true);
    expect(isConnectActionDisabled({ ...inspected(true), pending: true })).toBe(true);
    expect(isConnectActionDisabled({ ...inspected(true), failed: 'setupConflict' })).toBe(true);
  });

  it('names the press for what it will do', () => {
    expect(connectActionLabelKey({ ...inspected(false), pending: true })).toBe('savePending');
    expect(connectActionLabelKey({ ...inspected(false), failed: 'connectFailed' })).toBe('retrySave');
    expect(connectActionLabelKey(inspected(true, true))).toBe('resumeSetup');
    expect(connectActionLabelKey(inspected(false))).toBe('connectAction');
  });
});
