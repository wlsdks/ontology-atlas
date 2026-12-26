import type { ConnectorReached, ConnectorValue, HandedConnector, TalkMode, TalkOpenInput } from '@/shared/contract/task-asks';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { ACP_SECRET_REF_KEY } from '@/shared/lib/connectors/tauri-connector-secrets';

import { asRecord, textValue } from '../adapter-json';
import { VAULT_MCP_SERVER_NAME } from '../runtime-wiring/vault-mcp-server';
import type { TalkOpened, TalkOpening } from './talk-contract';

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function valuesOf(entries: unknown): ConnectorValue[] {
  return listOf(entries).flatMap((entry): ConnectorValue[] => {
    const { name, value, [ACP_SECRET_REF_KEY]: reference } = asRecord(entry);
    if (typeof name !== 'string') return [];
    if (typeof reference === 'string') return [{ name, value: { kind: 'secret', reference } }];
    return typeof value === 'string' ? [{ name, value: { kind: 'plain', value } }] : [];
  });
}

function connectorOf(server: unknown): HandedConnector[] {
  const { name, url, headers, command, args, env } = asRecord(server);
  if (typeof name !== 'string' || name === VAULT_MCP_SERVER_NAME) return [];
  const reached: ConnectorReached | null = typeof url === 'string' ? { kind: 'over-http', url, headers: valuesOf(headers) }
    : typeof command === 'string' ? { kind: 'by-command', command, args: listOf(args).filter((arg) => typeof arg === 'string'), env: valuesOf(env) }
      : null;
  return reached ? [{ name, reached }] : [];
}

const MODE: Readonly<Record<TalkOpening['mode'], TalkMode>> = { 'the-persons': 'the-persons', plan: 'plans' };

/** What Atlas opens it by: of its own server the page says only which code it reads, and Atlas starts it. */
export function openInputOf({ id, folder, conversation, message, instructions, servers, mode, model, run, limit, limitOfTalk, panel, keepsAsking }: TalkOpening): TalkOpenInput {
  const own = servers.find((server) => asRecord(server).name === VAULT_MCP_SERVER_NAME);
  const sourceRoot = listOf(asRecord(own).env).map(asRecord).find(({ name }) => name === 'OATLAS_REPO_ROOT')?.value;
  return {
    id, folder, program: 'claude-code', run, conversation, message, instructions, mode: MODE[mode], model, limit, limitOfTalk, panel, keepsAsking,
    atlasServer: own === undefined ? { kind: 'nobody' } : { kind: 'the-folder', sourceRoot: textValue(sourceRoot) },
    connectors: servers.flatMap(connectorOf),
  };
}

/** Opens a conversation of the person's own program in a terminal of its own. */
export async function openTalk(opening: TalkOpening): Promise<TalkOpened> {
  // `talk_open` takes no other program yet, and must never start this one in its place.
  if (opening.program !== 'claude-code') return { kind: 'refused', why: 'talk-open-did-not-start' };
  const pressed = await offerAndPress('talk_open', openInputOf(opening));
  if (pressed.kind === 'unknown') return pressed;
  const became = pressed.kind === 'ok' ? pressed.value[0]! : { kind: 'not-done' as const, failure: pressed.failure };
  switch (became.kind) {
    case 'done': return { kind: 'opened', terminal: became.did.terminal, fixCommands: became.did.fixCommands };
    case 'unknown': return became;
    case 'not-done': return { kind: 'refused', why: became.failure.code };
  }
}
