import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";

import type { useAcpRuntimeController } from "../../model/agent/use-acp-runtime-controller";
import type { useFirstMapRun } from "../../model/agent/use-first-map-run";
import type { useTopologyAgentOrchestration } from "../../model/agent/use-topology-agent-orchestration";
import type { useTopologyVaultReadModel } from "../../model/use-topology-vault-read-model";
import { useOrganizationOffer } from "../../model/use-organization-offer";

import { forgetSheetRequest, requestSetupSheet, useSetupUnderWay } from "@/features/agent-setup";
import { isBuildFromCodePrompt } from "@/features/first-run-starter";
import { AGENTS_CHAT_ADDRESS, DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { agentProvider } from "@/shared/lib/agent-chat/agent-provider";
import { selectOnAgentsPage } from "@/shared/lib/agent-chat/agents-page-selection";
import { readProjectOutline } from "@/shared/lib/open-vault/tauri-open-vault-tree-facts";
import type { OutlineFolder } from "@/shared/lib/open-vault/tree-facts-protocol";
import { contentsOfFolder, plainDocumentCount } from "@/shared/lib/vault-folder/folder-contents";
import { hostPlatformFrom } from "@/shared/lib/desktop-shell/host-platform";
import { firstMapSource, mapsCode, openedProjectOf } from "@/shared/lib/vault-folder/project-vault-dir";
import { useIsToBeSent } from "@/widgets/acp-chat-panel";
import { MapStartScreen, type MapStartHolds, type MapStartStage } from "@/widgets/map-start";

const NO_FOLDERS: readonly OutlineFolder[] = [];
/** The agent the start page offers to set up. */
const CLAUDE = "claude-acp";
const NONE_READ: ReadonlySet<string> = new Set();

/** Harness refuses its reads on Windows, so the Map offers no way there. */
function harnessReadsHere(): boolean {
  return hostPlatformFrom(navigator.userAgent) !== "windows";
}

/**
 * The folders of `source`, once Rust has listed them. A project the person gave no access to has
 * none to draw: its name alone stands, which is not an error to report.
 */
function useOutline(source: string | null, of: "source" | "notes"): readonly OutlineFolder[] | null {
  const [listed, setListed] = useState<{ key: string; folders: readonly OutlineFolder[] } | null>(null);
  const key = source === null ? null : `${of}:${source}`;
  useEffect(() => {
    if (source === null || key === null) return undefined;
    let left = false;
    const keep = (folders: readonly OutlineFolder[]) => { if (!left) setListed({ key, folders }); };
    readProjectOutline(source, of).then(({ folders }) => keep(folders), () => keep(NO_FOLDERS));
    return () => { left = true; };
  }, [key, of, source]);
  if (key === null) return NO_FOLDERS;
  return listed?.key === key ? listed.folders : null;
}

export function MapStartSurface({ vault, placeRoot, firstMapRun: run, agentOpeningRequest, acpRuntime, acpRuntimesPending, orchestration, inAppTurnRunning, onCreateByHand, onChooseFolder }: {
  vault: ReturnType<typeof useTopologyVaultReadModel>["vault"];
  placeRoot: string | null;
  firstMapRun: ReturnType<typeof useFirstMapRun>["run"];
  agentOpeningRequest: ReturnType<typeof useAcpRuntimeController>["agentOpeningRequest"];
  acpRuntime: ReturnType<typeof useAcpRuntimeController>["acpRuntime"];
  acpRuntimesPending: boolean;
  orchestration: Pick<ReturnType<typeof useTopologyAgentOrchestration>, "analyzePrompt" | "agentChatUsesRuntime" | "sendAnalyzeToAgent" | "openVaultAgent" | "agentDockOpen" | "directProvider">;
  /** Any turn of the Map's conversation: a first map asked for meanwhile waits for it. */
  inAppTurnRunning: boolean;
  onCreateByHand: () => void;
  onChooseFolder: () => void;
}) {
  const navigate = useNavigate({ from: "/$locale" });
  const contents = vault.manifest ? contentsOfFolder(vault.manifest) : null;
  const source = placeRoot === null ? null : firstMapSource(placeRoot);
  const isCode = placeRoot !== null && mapsCode(placeRoot);
  // Atlas's own README is no document of the person's.
  const documents = isCode ? 0 : plainDocumentCount(vault.manifest) - (vault.manifest?.docs.filter((doc) => doc.frontmatter?.kind === "vault-readme").length ?? 0);
  const holds: MapStartHolds = isCode ? { kind: "code" } : documents > 0 ? { kind: "notes", count: documents } : { kind: "nothing" };
  const folders = useOutline(holds.kind === "nothing" ? null : source, isCode ? "source" : "notes");
  const organizationOffer = useOrganizationOffer(isCode ? null : contents?.shape ?? null, placeRoot);
  const { analyzePrompt, agentChatUsesRuntime, sendAnalyzeToAgent, openVaultAgent, agentDockOpen, directProvider } = orchestration;

  // An API key or a local model answers in the dock instead of the card that sets Claude up.
  const dockShowsSetup = directProvider === null;
  const underWay = useSetupUnderWay(CLAUDE);
  // Shutting the dock, or leaving, takes back a sheet it had not opened yet.
  useEffect(() => (dockShowsSetup && agentDockOpen ? forgetSheetRequest : undefined), [dockShowsSetup, agentDockOpen]);
  const showSetup = () => {
    if (dockShowsSetup) {
      openVaultAgent();
      return;
    }
    selectOnAgentsPage(CLAUDE);
    void navigate(AGENTS_CHAT_ADDRESS);
  };
  const setUpAgent = () => {
    requestSetupSheet(CLAUDE);
    showSetup();
  };

  const agent = agentChatUsesRuntime ? acpRuntime?.label ?? null : null;
  const provider = agentProvider(acpRuntime?.id);
  const waits = useIsToBeSent(agentOpeningRequest?.nonce ?? null);
  const isAsked = waits && agentOpeningRequest !== null && isBuildFromCodePrompt(agentOpeningRequest.text);
  const stage: MapStartStage = run?.turn?.asking && agent !== null
    ? { kind: "asking", agent }
    : run?.turn
      ? { kind: "drawing", startedAt: run.startedAt, reading: run.reading, stopping: run.turn.stopping }
      : isAsked && agent !== null
        ? inAppTurnRunning ? { kind: "queued" } : { kind: "connecting", agent, provider }
        : run?.ended && agent !== null
          ? { kind: "ended", stopped: run.ended === "stopped" }
          : agent !== null
            ? { kind: "ready", agent, provider }
            : acpRuntimesPending ? { kind: "checking" } : agentDockOpen && dockShowsSetup ? { kind: "setting-up" } : underWay ? { kind: "under-way", what: underWay } : { kind: "no-agent" };

  // The picture arrives once, whole; the words above it never wait for a disk.
  return (
    <MapStartScreen
      project={vault.handle?.name ?? ""}
      folders={folders ?? NO_FOLDERS}
      pictureReady={folders !== null}
      holds={holds}
      stage={stage}
      mapPlace={source !== null && placeRoot !== null && source !== placeRoot ? `${placeRoot.slice(source.length + 1).replaceAll("\\", "/")}/` : null}
      read={run?.read ?? NONE_READ}
      prompt={analyzePrompt}
      onBuild={sendAnalyzeToAgent}
      onSetUpAgent={setUpAgent}
      onShowSetup={showSetup}
      onOpenConversation={openVaultAgent}
      onStop={run?.stop ?? null}
      onCreateByHand={onCreateByHand}
      onChooseFolder={onChooseFolder}
      onOpenDocuments={() => void navigate({ to: "/$locale/docs/" })}
      // An agent run in a terminal connects on the MCP screen.
      onOpenMcp={() => void navigate(DESTINATION_ADDRESS.mcp)}
      onOpenHarness={isCode && placeRoot !== null && openedProjectOf(placeRoot) !== null && harnessReadsHere() ? () => void navigate(DESTINATION_ADDRESS.architecture) : null}
      onUseAsOrganization={organizationOffer ? () => void organizationOffer.turnIntoOrganization() : null}
      organizationBusy={organizationOffer?.busy ?? false}
    />
  );
}
