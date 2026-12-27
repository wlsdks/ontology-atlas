import { useEffect, useRef } from "react";

import { isLibraryTurn, workRuns, type useActiveTurn } from "@/features/work-run";
import { keptWaitingRuntimeId } from "@/widgets/agent-talk-panel";

import { libraryConversationKey } from "../../lib/turns/conversation-key";
import type { LibrarySelection } from "../library-selection";

/**
 * The doors the app session's work cards open into this folder's Library: opening it reads every
 * finished Library turn and brings a running one back on screen, and a card's door (a turn's
 * conversation, the page it wrote, the check results) opens once this folder's Library is showing.
 * A turn Unknowns started is never taken here: its card opens Unknowns, which reads it. A Library
 * conversation left while its card waited is parked with that card, and opening the Library shows it.
 */
export function useWorkRunDoors({ hasFolder, workVaultScope, conversationRoot, writingTurn, choose, setAgentOpen, setAgentRuntime }: {
  hasFolder: boolean;
  workVaultScope: string;
  /** The folder's path, which names its Library conversations. */
  conversationRoot: string | null;
  /** This folder's running turn when the Library opened, whichever screen started it. */
  writingTurn: ReturnType<typeof useActiveTurn>;
  choose: (next: LibrarySelection) => void;
  setAgentOpen: (open: boolean) => void;
  setAgentRuntime: (runtimeId: string) => void;
}) {
  const returningTurn = useRef(writingTurn);
  useEffect(() => {
    if (!hasFolder) return;
    workRuns.seeLibraryTurns(workVaultScope);
    const turn = returningTurn.current;
    if (!turn || turn.folder !== workVaultScope || !isLibraryTurn(turn)) return;
    setAgentRuntime(turn.runtimeId);
    setAgentOpen(true);
  }, [hasFolder, setAgentOpen, setAgentRuntime, workVaultScope]);
  useEffect(() => {
    if (!hasFolder || !conversationRoot) return;
    const runtimeId = keptWaitingRuntimeId((tool) => libraryConversationKey(conversationRoot, tool));
    if (!runtimeId) return;
    setAgentRuntime(runtimeId);
    setAgentOpen(true);
  }, [conversationRoot, hasFolder, setAgentOpen, setAgentRuntime]);
  useEffect(() => {
    if (!hasFolder) return;
    const takeTurnDoor = () => {
      const { turnDoor, runs } = workRuns.read();
      const entry = turnDoor ? runs.get(`turn:${turnDoor.turnId}`) : null;
      if (!turnDoor || entry?.kind !== "turn" || entry.run.folder !== workVaultScope || !isLibraryTurn(entry.run)) return;
      workRuns.takeTurnDoor(turnDoor.turnId);
      if (turnDoor.kind === "page") {
        choose({ kind: "wiki", slug: turnDoor.page });
        return;
      }
      setAgentRuntime(entry.run.runtimeId);
      setAgentOpen(true);
    };
    // A door opened before this page mounted is taken now; later ones as the store announces them.
    takeTurnDoor();
    return workRuns.subscribe(takeTurnDoor);
  }, [choose, hasFolder, setAgentOpen, setAgentRuntime, workVaultScope]);
  useEffect(() => {
    if (!hasFolder) return;
    const takeDoor = () => {
      const { door, run } = workRuns.read();
      if (!door || !run || run.folder !== workVaultScope || door.runId !== run.id) return;
      workRuns.takeDoor(door.runId);
      if (door.kind === "results") choose({ kind: "report" });
      else setAgentOpen(true);
    };
    takeDoor();
    return workRuns.subscribe(takeDoor);
  }, [choose, hasFolder, setAgentOpen, workVaultScope]);
}
