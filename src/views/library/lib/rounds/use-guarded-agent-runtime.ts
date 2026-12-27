import { useEffect, useState } from "react";

import { talkProgramOf } from "@/features/acp-session";
import { onAcpRuntimesChanged } from "@/shared/lib/agent-chat/runtimes-changed";
import { detectAcpRuntimes } from "@/shared/lib/agent-chat/tauri-acp";

type DetectedRuntimes = Awaited<ReturnType<typeof detectAcpRuntimes>>;

export interface GuardedAcpRuntime {
  id: string;
  label: string;
}

/** The one program a round runs over. */
const runsRounds = ({ id }: { id: string }): boolean => talkProgramOf(id) === "claude-code";

/** Claude Code where it is signed in, or null: a round never runs on any other. */
export function pickGuardedRuntime(detected: DetectedRuntimes): GuardedAcpRuntime | null {
  const picked = (detected ?? []).find((candidate) => candidate.state === "ready" && runsRounds(candidate));
  return picked ? { id: picked.id, label: picked.label } : null;
}

/** What the scan found out; `unknown` when it failed, or could not tell whether Claude Code is signed in. */
export type GuardedRuntimeScan = { status: "checking" | "unknown" | "none" } | { status: "ready"; runtime: GuardedAcpRuntime };

const CHECKING: GuardedRuntimeScan = { status: "checking" };

function scanOf(detected: DetectedRuntimes): GuardedRuntimeScan {
  const runtime = pickGuardedRuntime(detected);
  if (runtime) return { status: "ready", runtime };
  const untold = (detected ?? []).some((candidate) => candidate.state === "login-unknown" && runsRounds(candidate));
  return { status: untold ? "unknown" : "none" };
}

/** The same two-step scan the Library runs: the fast pass names tools on disk, only the login probe settles it. */
export function useGuardedAcpRuntime(rootPath: string | null): GuardedRuntimeScan {
  const [scan, setScan] = useState<GuardedRuntimeScan>(CHECKING);
  useEffect(() => {
    let cancelled = false;
    const apply = (detected: DetectedRuntimes, settled: boolean) => {
      if (cancelled) return;
      const next = scanOf(detected);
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
  }, [rootPath]);
  return scan;
}
