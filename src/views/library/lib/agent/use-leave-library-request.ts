import { useLayoutEffect, type RefObject } from "react";

import type { LintFinding } from "@/features/library";
import { workRuns } from "@/features/work-run";
import { leaveRequest, useSayNotSent, type AcpChatPanelProps } from "@/widgets/acp-chat-panel";

import type { LibraryAgentOpeningRequest } from "../../ui/agent/LibraryAgentDock";
import { beginLeftLibraryRequest, leftLibraryDoor, leftLibraryRequest } from "./left-library-request";

export type LeaveLibraryConversation = (conversation: {
  keepKey: string;
  props: AcpChatPanelProps;
  request: LibraryAgentOpeningRequest | null;
}) => void;

/**
 * What becomes of a request its agent has not taken when the Library goes: the app session keeps
 * one whose turn may run away from here, and any other is given back in words.
 */
export function useLeaveLibraryRequest({ vaultRoot, folder, folderName, pendingFixRef, questionOf, giveRefreshBack }: {
  vaultRoot: string | null;
  folder: string;
  folderName: string;
  pendingFixRef: RefObject<LintFinding | null>;
  /** The question a request that ends with the Library asked. */
  questionOf: (kind: LibraryAgentOpeningRequest["kind"]) => string | undefined;
  giveRefreshBack: () => void;
}): LeaveLibraryConversation {
  const sayNotSent = useSayNotSent();
  useLayoutEffect(() => {
    pendingFixRef.current ??= leftLibraryRequest(vaultRoot)?.finding ?? null;
  }, [pendingFixRef, vaultRoot]);
  return ({ keepKey, props, request }) => {
    leaveRequest({
      keepKey,
      request,
      stay: ({ nonce, text }) => {
        const opening = nonce === null ? null : request;
        const door = leftLibraryDoor(opening?.kind ?? "typed");
        const openFolder = workRuns.read().folder;
        if (door === null || props.vaultRoot === null || (openFolder !== null && openFolder !== folder)) return null;
        const run = {
          vaultRoot: props.vaultRoot, folder, folderName, owner: keepKey, runtimeId: props.runtimeId, agent: props.runtimeLabel, door,
          request: opening ? "" : text,
          opening: opening && { request: opening, finding: opening.kind === "fix" ? pendingFixRef.current : null },
        };
        return { props, begin: (stop) => beginLeftLibraryRequest(run, stop) };
      },
      giveBack: ({ nonce, text }) => {
        const kind = nonce === null ? null : request?.kind ?? null;
        sayNotSent(kind === null ? text : questionOf(kind));
        if (kind === "refresh") giveRefreshBack();
      },
    });
  };
}
