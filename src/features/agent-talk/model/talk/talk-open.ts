import type { HandedConnector, TalkMode, TalkOpenInput } from '@/shared/contract/task-asks';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { tellConnectorsChanged } from '@/shared/lib/connectors/connectors-changed';

import { asRecord, textValue } from '../adapter-json';
import { VAULT_MCP_SERVER_NAME } from '../runtime-wiring/vault-mcp-server';
import type { TalkOpened, TalkOpening } from './talk-contract';

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function connectorOf(server: unknown): HandedConnector[] {
  const { folder, name, line } = asRecord(server);
  return typeof folder === 'string' && typeof name === 'string' && typeof line === 'string' ? [{ folder, name, line }] : [];
}

const MODE: Readonly<Record<TalkOpening['mode'], TalkMode>> = { 'the-persons': 'the-persons', plan: 'plans' };

/** What Atlas opens it by: of its own server the page says only which code it reads, and Atlas starts it. */
export function openInputOf({ id, folder, program, conversation, message, instructions, servers, mode, model, effort, run, limit, limitOfTalk, panel, keepsAsking, mayHaveHand, handFor }: TalkOpening): TalkOpenInput {
  const own = servers.find((server) => asRecord(server).name === VAULT_MCP_SERVER_NAME);
  const sourceRoot = listOf(asRecord(own).env).map(asRecord).find(({ name }) => name === 'OATLAS_REPO_ROOT')?.value;
  return {
    id, folder, program, run, conversation, message, instructions, mode: MODE[mode], model, effort, limit, limitOfTalk, panel, keepsAsking, mayHaveHand, handFor,
    atlasServer: own === undefined ? { kind: 'nobody' } : { kind: 'the-folder', sourceRoot: textValue(sourceRoot) },
    connectors: servers.flatMap(connectorOf),
  };
}

/** Opens a conversation of the person's own program in a terminal of its own. */
export async function openTalk(opening: TalkOpening): Promise<TalkOpened> {
  const pressed = await offerAndPress('talk_open', openInputOf(opening));
  if (pressed.kind === 'unknown') return pressed;
  const became = pressed.kind === 'ok' ? pressed.value[0]! : { kind: 'not-done' as const, failure: pressed.failure };
  switch (became.kind) {
    case 'done': return { kind: 'opened', terminal: became.did.terminal, fixCommands: became.did.fixCommands, hand: became.did.hand, standsIn: became.did.standsIn };
    case 'unknown': return became;
    case 'not-done':
      // Another program changed the file, so the next opening names what stands there now.
      if (became.failure.code === 'talk-open-connector-changed') tellConnectorsChanged();
      return { kind: 'refused', why: became.failure.code };
  }
}
