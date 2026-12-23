import { ownValue } from '@/shared/lib/own-value';

/** Who runs the model behind each agent Atlas can start (`isGuardedRuntime`): the company that receives what the agent reads. */
const PROVIDER_OF_RUNTIME: Readonly<Record<string, string>> = {
  'claude-acp': 'Anthropic',
  'codex-acp': 'OpenAI',
};

/** Null for an agent whose provider Atlas does not know; the screen then says "the AI service it uses". */
export function agentProvider(runtimeId: string | null | undefined): string | null {
  return runtimeId ? ownValue(PROVIDER_OF_RUNTIME, runtimeId) ?? null : null;
}
