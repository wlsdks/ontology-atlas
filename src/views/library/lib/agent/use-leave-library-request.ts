import { useLayoutEffect, type RefObject } from "react";
import { useTranslations } from "use-intl";

import type { LintFinding } from "@/features/library";
import { workRuns } from "@/features/work-run";
import { leaveRequests, useSayNotSent, type AgentTalkPanelProps, type NotSentReason, type StayingRequest } from "@/widgets/agent-talk-panel";

import type { LibraryAgentOpeningRequest } from "../../ui/agent/LibraryAgentDock";
import { beginLeftLibraryRequest, followLeftLibraryRequest, leftLibraryDoor, leftLibraryRequest } from "./left-library-request";

/** What the page does with a request its agent has not taken, for the dock that holds the conversation. */
export interface LibraryRequestHost {
  /** The Library, or its folder, goes from under the conversation. */
  leave: (conversation: { keepKey: string; props: AgentTalkPanelProps; request: LibraryAgentOpeningRequest | null }) => void;
  nameOf: (request: LibraryAgentOpeningRequest) => string | undefined;
  /** Another request took the place of one that was waiting. */
  giveReplacedBack: (replaced: LibraryAgentOpeningRequest, by: LibraryAgentOpeningRequest | null, named: string | undefined, reason: NotSentReason | null) => void;
}

/**
 * What becomes of a request its agent has not taken: when the Library goes, the app session keeps one
 * whose turn may run away from here, and any other is given back in words, as is one replaced here.
 */
export function useLeaveLibraryRequest({ vaultRoot, folder, folderName, pendingFixRef, questionOf, giveRefreshBack }: {
  vaultRoot: string | null;
  folder: string;
  folderName: string;
  pendingFixRef: RefObject<readonly LintFinding[]>;
  /** The question a request that ends with the Library asked. */
  questionOf: (kind: LibraryAgentOpeningRequest["kind"]) => string | undefined;
  giveRefreshBack: () => void;
}): LibraryRequestHost {
  const t = useTranslations("library");
  const sayNotSent = useSayNotSent();
  useLayoutEffect(() => {
    if (pendingFixRef.current.length === 0) pendingFixRef.current = leftLibraryRequest(vaultRoot)?.findings ?? [];
  }, [pendingFixRef, vaultRoot]);
  const nameOf = ({ kind }: LibraryAgentOpeningRequest): string | undefined => {
    switch (kind) {
      case "compile":
        return t("stage.compile.title");
      case "fix":
        return t("wiki.fixWithAgent");
      case "import":
        return t("sources.import");
      case "propose":
        return t("wiki.propose");
      case "lint":
        return t("wiki.lint");
      case "ask":
      case "refresh":
        return questionOf(kind);
    }
  };
  return {
    nameOf,
    leave: ({ keepKey, props, request }) => {
      const stay = (opening: LibraryAgentOpeningRequest | null, text: string): StayingRequest | null => {
        const door = leftLibraryDoor(opening?.kind ?? "typed");
        const openFolder = workRuns.read().folder;
        if (door === null || props.vaultRoot === null || (openFolder !== null && openFolder !== folder)) return null;
        const run = {
          vaultRoot: props.vaultRoot, folder, folderName, owner: keepKey, runtimeId: props.runtimeId, agent: props.runtimeLabel, door,
          request: opening ? "" : text,
          opening: opening && { request: opening, findings: opening.kind === "fix" ? pendingFixRef.current : [] },
        };
        return {
          props,
          begin: (host) => beginLeftLibraryRequest(run, host),
          saysUnsent: door === "check",
          behind: () => followLeftLibraryRequest(run),
        };
      };
      leaveRequests({
        keepKey,
        request,
        stay: ({ kind, text }) => (kind === "door" && request === null ? null : stay(kind === "door" ? request : null, text)),
        giveBack: ({ kind, named }, reason) => {
          sayNotSent(named, reason);
          if (kind === "door" && request?.kind === "refresh") giveRefreshBack();
        },
      });
    },
    giveReplacedBack: (replaced, by, named, reason) => {
      // Only its own page takes a rewrite back, and it says so where the person pressed.
      if (reason && !(replaced.kind === "refresh" && by === null)) sayNotSent(named, reason);
      if (replaced.kind === "refresh" && by?.kind !== "refresh") giveRefreshBack();
    },
  };
}
