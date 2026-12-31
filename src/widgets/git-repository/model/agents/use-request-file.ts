import { useEffect, useState } from "react";

import type { AgentChangesFileOutput } from "@/shared/contract/agent-changes";
import { call } from "@/shared/lib/atlas-client/call";

/** What one request changed in one file; `null` while it is read, and `not-kept` too where the read failed. */
export function useRequestFile(vaultPath: string, request: string, path: string): AgentChangesFileOutput | null {
  const [answer, setAnswer] = useState<AgentChangesFileOutput | null>(null);
  useEffect(() => {
    let isOver = false;
    void call("agent_changes_file", { repositoryPath: vaultPath, request, path }).then((reply) => {
      if (!isOver) setAnswer(reply.kind === "ok" ? reply.value : { kind: "not-kept" });
    });
    return () => {
      isOver = true;
    };
  }, [vaultPath, request, path]);
  return answer;
}
