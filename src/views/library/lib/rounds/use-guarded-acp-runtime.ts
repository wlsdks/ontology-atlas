import { useEffect, useState } from "react";

import { isGuardedRuntime } from "@/features/acp-session";
import { onAcpRuntimesChanged } from "@/shared/lib/agent-chat/runtimes-changed";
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

/** What the scan found out; `unknown` when it failed, or could not tell whether a guarded tool is signed in. */
export type GuardedRuntimeScan = { status: "checking" | "unknown" | "none" } | { status: "ready"; runtime: GuardedAcpRuntime };

const CHECKING: GuardedRuntimeScan = { status: "checking" };

function scanOf(detected: DetectedRuntimes, defaultRuntime: string): GuardedRuntimeScan {
  const runtime = pickGuardedRuntime(detected, defaultRuntime);
  if (runtime) return { status: "ready", runtime };
  const untold = (detected ?? []).some(
    (candidate) => (candidate.state === "login-unknown" || candidate.state === "cli-unknown") && isGuardedRuntime(candidate.id, candidate.isolated),
  );
  return { status: untold ? "unknown" : "none" };
}

/** The same two-step scan the Library runs: the fast pass names tools on disk, only the login probe settles it. */
export function useGuardedAcpRuntime(rootPath: string | null): GuardedRuntimeScan {
  const [scan, setScan] = useState<GuardedRuntimeScan>(CHECKING);
  const defaultRuntime = useAgentDefaults().automations.runtime;
  useEffect(() => {
    let cancelled = false;
    const apply = (detected: DetectedRuntimes, settled: boolean) => {
      if (cancelled) return;
      const next = scanOf(detected, defaultRuntime);
      setScan(settled || next.status === "ready" ? next : CHECKING);
    };
    void detectAcpRuntimes()
      .then((fast) => {
        apply(fast, false);
        return detectAcpRuntimes({ probeLogin: true });
      })
      .then((probed) => apply(probed, true))
      .catch(() => {
        if (!cancelled) setScan({ status: "unknown" });
      });
    // A run that ended for want of a sign-in works after one, with no restart.
    const stopListening = onAcpRuntimesChanged(() => {
      void detectAcpRuntimes({ probeLogin: true, force: true }).then(
        (probed) => apply(probed, true),
        () => { if (!cancelled) setScan({ status: "unknown" }); },
      );
    });
    return () => {
      cancelled = true;
      stopListening();
    };
  }, [defaultRuntime, rootPath]);
  return scan;
}
