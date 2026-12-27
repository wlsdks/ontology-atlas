import { useMemo } from "react";
import { useTranslations } from "use-intl";

import { CODING_AGENT_ANSWERER, dockAnswererPreference, resolveDockAnswerer } from "@/shared/lib/llm-connection/dock-answerer";
import { hostOfBaseUrl } from "@/shared/lib/llm-connection/local-endpoint";
import { isLoopbackAuthority } from "@/shared/lib/llm-connection/loopback";
import { LOCAL_PROVIDER } from "@/shared/lib/llm-connection/tauri-secrets";
import { useDirectConnections } from "@/shared/lib/llm-connection/use-direct-connections";
import type { DirectAnswerer } from "@/shared/ui/agent-dock/answerer-picker";
import type { TalkRuntimes } from "@/widgets/agent-talk-panel";
import { useKeptConnection } from "@/widgets/vault-agent-panel";

/** The coding-agent dock's picker value for a tool. */
export const RUNTIME_VALUE_PREFIX = "runtime:";

/**
 * Who answers in the app's talk. One panel, one door: whoever the person chose in its picker, else the
 * detected coding agent (with this folder's MCP tools), else a key or local model; never both at once.
 */
export function useTalkAnswerer({ folder, runtimes: { agentRuntime, agentRuntimes } }: { folder: string | null; runtimes: Pick<TalkRuntimes, "agentRuntime" | "agentRuntimes"> }) {
  const tAgent = useTranslations("vaultAgentPanel");
  const codingAgentReady = Boolean(agentRuntime && folder);
  const { providers, localEndpoint } = useDirectConnections();
  const chosen = dockAnswererPreference.use();
  const { provider: keptProvider, atWork: builtInAtWork, replace: replaceBuiltIn, letGo: letBuiltInGo } = useKeptConnection(folder);
  const answerer = keptProvider ?? resolveDockAnswerer({ chosen, codingAgentReady, directProviders: providers });
  const agentChatUsesRuntime = answerer === CODING_AGENT_ANSWERER;
  const directAnswerers = useMemo<DirectAnswerer[]>(
    () => (providers ?? []).map((provider) => {
      if (provider !== LOCAL_PROVIDER) return { provider, label: tAgent(`provider.${provider}`), kind: tAgent("connection.badgeKey") };
      const host = hostOfBaseUrl(localEndpoint?.baseUrl ?? "");
      return { provider, label: localEndpoint?.model || host, kind: tAgent(isLoopbackAuthority(host) ? "connection.badgeLocal" : "connection.badgeAddress") };
    }),
    [localEndpoint, providers, tAgent],
  );
  const codingAgentAnswerers = useMemo(() => (folder ? agentRuntimes.map(({ id, label }) => ({ id, label })) : []), [agentRuntimes, folder]);
  return {
    codingAgentReady, codingAgentAnswerers, directAnswerers, localEndpoint, agentChatUsesRuntime,
    directProvider: answerer === CODING_AGENT_ANSWERER ? null : answerer,
    keptProvider, builtInAtWork, replaceBuiltIn, letBuiltInGo,
  };
}
