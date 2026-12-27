import type { ComponentProps } from "react";

import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { AgentTalkPanel, AgentDockFrame, useDockedConversation } from "@/widgets/agent-talk-panel";

import type { ProjectAgentOpeningRequest, ProjectAgentRuntime } from "../lib/use-project-agent";

/** The guarded conversation docked to a project page. */
export function ProjectAgentDock({
  open,
  projectName,
  projectDoor,
  runtime,
  runtimes,
  onRuntimeChange,
  vaultRoot,
  mcpServers,
  openingRequest,
  knownSlugs,
  onClose,
  onTurnActivityChange,
  chatWidth,
}: {
  open: boolean;
  projectName: string;
  /** This project's page, where a card waiting in its conversation is answered. */
  projectDoor: AppAddress;
  runtime: ProjectAgentRuntime;
  runtimes: readonly ProjectAgentRuntime[];
  onRuntimeChange: (runtimeId: string) => void;
  vaultRoot: string;
  mcpServers: unknown[];
  openingRequest: ProjectAgentOpeningRequest | null;
  knownSlugs: ReadonlySet<string>;
  onClose: () => void;
  onTurnActivityChange: ComponentProps<typeof AgentTalkPanel>["onTurnActivityChange"];
  chatWidth: {
    width: number;
    setWidth: (width: number) => void;
    commitWidth: (width: number) => void;
  };
}) {
  const keepKey = `project:${vaultRoot}:${runtime.id}`;
  const onSessionTold = useDockedConversation(keepKey, vaultRoot);
  return (
    <AgentDockFrame
      open={open}
      onClose={onClose}
      chatWidth={chatWidth}
      frameTestId="project-agent-dock-frame"
      surfaceTestId="project-agent-dock"
      rightDock="project-agent"
      requestKind={openingRequest?.kind}
      about={projectName}
      agent={runtime.label}
    >
      {(sessionEnabled) => (
        <AgentTalkPanel
          key={runtime.id}
          keepKey={keepKey}
          onSessionTold={onSessionTold}
          runtimeId={runtime.id}
          runtimeLabel={runtime.label}
          runtimes={runtimes}
          onRuntimeChange={onRuntimeChange}
          vaultRoot={vaultRoot}
          askDoor={projectDoor}
          mcpServers={mcpServers}
          sessionEnabled={sessionEnabled}
          resumeLatest
          putAway={!open}
          openingRequest={openingRequest}
          knownSlugs={knownSlugs}
          onTurnActivityChange={onTurnActivityChange}
        />
      )}
    </AgentDockFrame>
  );
}
