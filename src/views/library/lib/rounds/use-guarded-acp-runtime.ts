import { useEffect, useState } from "react";

import { isGuardedRuntime } from "@/features/acp-session";
import { detectAcpRuntimes } from "@/shared/lib/agent-chat/tauri-acp";
import { useAgentDefaults, usableDefault } from "@/shared/lib/preferences/agent-default-preferences";

type DetectedRuntimes = Awaited<ReturnType<typeof detectAcpRuntimes>>;

export interface GuardedAcpRuntime {
  id: string;
  label: string;
}

/**
 * A runtime that is logged in, verified and guarded, or null: a round never runs on any other. The
 * automations default when it is one of them, else the first.
 */
export function pickGuardedRuntime(detected: DetectedRuntimes, defaultRuntime: string): GuardedAcpRuntime | null {
  const usable = (detected ?? []).filter(
    (candidate) => candidate.state === "ready" && candidate.verified && isGuardedRuntime(candidate.id, candidate.isolated),
  );
  const chosen = usableDefault(defaultRuntime, usable);
  const picked = usable.find((candidate) => candidate.id === chosen) ?? usable[0];
  return picked ? { id: picked.id, label: picked.label } : null;
}

/** The same two-step scan the Library runs: the fast pass names tools on disk, only the login probe makes `ready`. */
export function useGuardedAcpRuntime(rootPath: string | null): GuardedAcpRuntime | null {
  const [runtime, setRuntime] = useState<GuardedAcpRuntime | null>(null);
  const defaultRuntime = useAgentDefaults().automations.runtime;
  useEffect(() => {
    let cancelled = false;
    const apply = (detected: DetectedRuntimes) => {
      if (!cancelled) setRuntime(pickGuardedRuntime(detected, defaultRuntime));
    };
    void detectAcpRuntimes()
      .then((fast) => {
        apply(fast);
        return detectAcpRuntimes({ probeLogin: true });
      })
      .then(apply)
      .catch(() => {
        if (!cancelled) setRuntime(null);
      });
    return () => {
      cancelled = true;
    };
  }, [defaultRuntime, rootPath]);
  return runtime;
}
