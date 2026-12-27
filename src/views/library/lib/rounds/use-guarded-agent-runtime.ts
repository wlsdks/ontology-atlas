import { useEffect, useState } from "react";

import { talkProgramOf } from "@/features/agent-talk";
import { onAgentRuntimesChanged } from "@/shared/lib/agent-chat/runtimes-changed";
import { detectAgentRuntimes } from "@/shared/lib/agent-chat/agent-runtimes";

type DetectedRuntimes = Awaited<ReturnType<typeof detectAgentRuntimes>>;

export interface GuardedAgentRuntime {
  id: string;
  label: string;
}

/** The one program a round runs over. */
const runsRounds = ({ id }: { id: string }): boolean => talkProgramOf(id) === "claude-code";

/** Claude Code where it is signed in, or null: a round never runs on any other. */
export function pickGuardedRuntime(detected: DetectedRuntimes): GuardedAgentRuntime | null {
  const picked = (detected ?? []).find((candidate) => candidate.state === "ready" && runsRounds(candidate));
  return picked ? { id: picked.id, label: picked.label } : null;
}

/** What the scan found out; `unknown` when it failed, or could not tell whether Claude Code is signed in. */
export type GuardedRuntimeScan = { status: "checking" | "unknown" | "none" } | { status: "ready"; runtime: GuardedAgentRuntime };

const CHECKING: GuardedRuntimeScan = { status: "checking" };

function scanOf(detected: DetectedRuntimes): GuardedRuntimeScan {
  const runtime = pickGuardedRuntime(detected);
  if (runtime) return { status: "ready", runtime };
  const untold = (detected ?? []).some((candidate) => candidate.state === "login-unknown" && runsRounds(candidate));
  return { status: untold ? "unknown" : "none" };
}

/** The same two-step scan the Library runs: the fast pass names tools on disk, only the login probe settles it. */
export function useGuardedAgentRuntime(rootPath: string | null): GuardedRuntimeScan {
  const [scan, setScan] = useState<GuardedRuntimeScan>(CHECKING);
  useEffect(() => {
    let cancelled = false;
    const apply = (detected: DetectedRuntimes, settled: boolean) => {
      if (cancelled) return;
      const next = scanOf(detected);
      setScan(settled || next.status === "ready" ? next : CHECKING);
    };
    void detectAgentRuntimes()
      .then((fast) => {
        apply(fast, false);
        return detectAgentRuntimes({ probeLogin: true });
      })
      .then((probed) => apply(probed, true))
      .catch(() => {
        if (!cancelled) setScan({ status: "unknown" });
      });
    // A run that ended for want of a sign-in works after one, with no restart.
    const stopListening = onAgentRuntimesChanged(() => {
      void detectAgentRuntimes({ probeLogin: true, force: true }).then(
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
