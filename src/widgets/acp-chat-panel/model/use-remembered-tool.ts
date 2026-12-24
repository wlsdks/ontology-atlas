import { useCallback, useState } from 'react';

import { rememberTool, rememberedTool } from '@/features/acp-session';
import {
  preferredConversationRuntime,
  useAgentDefaults,
  usableDefault,
} from '@/shared/lib/preferences/agent-default-preferences';

import { keptAwayRuntimeId, keptPanels } from './kept-panels';

/**
 * Seats the tool last chosen in this folder, else the app's default tool, once the folder and the
 * usable tools are both known, and again when the folder changes. A changed default re-seats only
 * while no conversation is open, so it never swaps the tool under a live one. Returns the setter a
 * person's own pick goes through. `setRuntimeId` must be state of the component that calls this hook.
 */
export function useRememberedTool({
  vaultRoot,
  runtimes,
  runtimeId,
  setRuntimeId,
  held = false,
}: {
  vaultRoot: string | null;
  runtimes: ReadonlyArray<{ id: string }>;
  runtimeId: string | null;
  setRuntimeId: (runtimeId: string) => void;
  held?: boolean;
}): (runtimeId: string) => void {
  const defaultRuntime = useAgentDefaults().conversation.runtime;
  // The default's readiness is part of the seat: a login check that finishes later can still seat it.
  const seat = `${defaultRuntime}\u0000${usableDefault(defaultRuntime, runtimes) ?? ''}`;
  const [seatedFor, setSeatedFor] = useState<{ folder: string; seat: string } | null>(null);
  if (vaultRoot !== null && runtimes.length > 0 && (seatedFor?.folder !== vaultRoot || seatedFor.seat !== seat)) {
    const folderChanged = seatedFor?.folder !== vaultRoot;
    setSeatedFor({ folder: vaultRoot, seat });
    const preferred = preferredConversationRuntime(rememberedTool(vaultRoot), defaultRuntime, runtimes)
      // Back to automatic with no conversation open: the first usable tool, as with nothing chosen.
      ?? (folderChanged ? null : (runtimes[0]?.id ?? null));
    if (
      preferred !== null
      && preferred !== runtimeId
      && !held
      // A conversation of this folder still running out of sight keeps its tool until it is seated again.
      && keptAwayRuntimeId(vaultRoot) === null
      && (folderChanged || keptPanels.read().length === 0)
    ) {
      setRuntimeId(preferred);
    }
  }
  return useCallback(
    (chosen: string) => {
      rememberTool(vaultRoot, chosen);
      setRuntimeId(chosen);
    },
    [setRuntimeId, vaultRoot],
  );
}
