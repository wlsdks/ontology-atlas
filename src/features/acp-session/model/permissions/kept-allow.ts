import { call } from '@/shared/lib/atlas-client/call';

/**
 * Whether the running program would write without a question by an allow that a file keeps and that it
 * was not told to ask about. Null where Rust did not say.
 */
export async function goesByAKeptAllow(acpSessionId: string): Promise<boolean | null> {
  const reply = await call('agent_kept_allow', { sessionId: acpSessionId });
  return reply.kind === 'ok' ? reply.value !== 'none' : null;
}
