import { getCurrentWindow } from '@tauri-apps/api/window';

import type { AgentStartInput, RememberedAsked, ResumeAsked, ServerAsked, ServerValueAsked } from '@/shared/contract/conversations';
import { ACP_SECRET_REF_KEY } from '@/shared/lib/connectors/tauri-connector-secrets';
import { preferredConversationModel, readAgentDefaults } from '@/shared/lib/preferences/agent-default-preferences';

import { asRecord } from '../adapter-json';
import { sessionSystemPrompt } from '../runtime-wiring/vault-handoff-prompt';
import { hasVaultMcpServer, VAULT_MCP_SERVER_NAME, vaultWriteConsentOn } from '../runtime-wiring/vault-mcp-server';
import { rememberedModel, seenModes, standingApart } from '../session-choices/remembered-choices';
import { endedEarlyRequests } from '../turns/ended-early';
import { withToldWork } from '../turns/told-work';

export interface StartWishes {
  runtimeId: string;
  vaultRoot: string;
  mcpServers: readonly unknown[] | undefined;
  systemPromptAppendix: string | null;
  locale: string;
  resumeLatest: boolean;
  resumeFirst: string | null;
}

/** What the last conversation left for this start. */
export interface StartsFrom {
  /** The one the app holds, begun again; null begins one. */
  conversation: string | null;
  /** The agent's conversation to open, or a blank one because the person asked for it. */
  opens: { session: string } | 'blank' | 'as-the-screen-says';
  hasLostItsMode: boolean;
}

export const windowLabel = () => getCurrentWindow().label;

export function startInput(wishes: StartWishes, { conversation, opens, hasLostItsMode }: StartsFrom): AgentStartInput {
  const { runtimeId, vaultRoot, mcpServers, systemPromptAppendix, locale } = wishes;
  const hasVaultServer = hasVaultMcpServer(mcpServers);
  const meta = withToldWork(runtimeId, null);
  return {
    conversation,
    window: windowLabel(),
    runtime: runtimeId,
    vaultPath: vaultRoot,
    fix: null,
    hasAtlasServer: vaultWriteConsentOn(mcpServers),
    atlasServer: hasVaultServer ? VAULT_MCP_SERVER_NAME : null,
    servers: (mcpServers ?? []).map(serverAsked),
    instructions: sessionSystemPrompt(hasVaultServer, locale, systemPromptAppendix),
    meta: meta && JSON.stringify(meta),
    resume: resumeAsked(opens, wishes),
    hasLostItsMode,
    keptModel: preferredConversationModel(rememberedModel(vaultRoot, runtimeId), runtimeId, readAgentDefaults().conversation),
    remembered: rememberedAsked(),
    appVersion: import.meta.env.ATLAS_PUBLIC_RELEASE_VERSION ?? 'unknown',
  };
}

function resumeAsked(opens: StartsFrom['opens'], { resumeLatest, resumeFirst }: StartWishes): ResumeAsked {
  if (opens === 'blank') return { kind: 'new' };
  if (opens !== 'as-the-screen-says') return { kind: 'session', session: opens.session };
  if (resumeLatest) return { kind: 'latest', first: resumeFirst, apart: standingApart() };
  return resumeFirst === null ? { kind: 'new' } : { kind: 'session', session: resumeFirst };
}

/** As many as the app takes, the latest. */
const MOST_REMEMBERED = 1_000;

const rememberedAsked = (): RememberedAsked[] => [
  ...seenModes().map(([session, mode]) => ({ kind: 'seen-mode' as const, session, mode })),
  ...endedEarlyRequests().map(({ session, text, repeat, how, hasBegun }) => ({
    kind: 'ended-early' as const, session, text, repeat, how: how === 'refused' ? 'on-refusal' as const : how, hasBegun,
  })),
].slice(-MOST_REMEMBERED);

/** The entries `vaultMcpServers` and `connectorAcpServers` make, which the protocol's own client is handed as they are. */
function serverAsked(server: unknown): ServerAsked {
  const { type, name, url, headers, command, args, env } = asRecord(server);
  if (type === 'http') return { kind: 'http', name: String(name), url: String(url), headers: valuesAsked(headers) };
  return { kind: 'stdio', name: String(name), command: String(command), args: Array.isArray(args) ? args.map(String) : [], env: valuesAsked(env) };
}

const valuesAsked = (entries: unknown): ServerValueAsked[] => (Array.isArray(entries) ? entries : []).map((entry) => {
  const { name, value, [ACP_SECRET_REF_KEY]: place } = asRecord(entry);
  if (typeof place === 'string') return { kind: 'held', name: String(name), place };
  return { kind: 'stated', name: String(name), value: String(value) };
});
