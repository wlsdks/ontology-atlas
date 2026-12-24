import type { AgentConnection } from './conversation-store';

/** Vendors' own names, one in every language, so the app's layout need not load the panel's words. */
const VENDOR_NAME = { anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Google Gemini', local: null };

/** Who answers, as another screen names it: the vendor, or the local model. */
export const agentName = (connection: AgentConnection | null): string | null =>
  connection && (connection.localEndpoint?.model ?? VENDOR_NAME[connection.provider]);
