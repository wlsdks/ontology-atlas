import { useState } from "react";
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { HOME_QUERY_KEYS } from "@/shared/lib/navigation/screen-searches";
import { useGitLook } from "@/shared/lib/open-vault/git-look";
import {
  ontologyNodeAddress,
  type KnowledgeGraphNode,
} from "@/entities/knowledge-graph";
import { type Project, projectDetailAddress } from "@/entities/project";
import { useProjects } from "@/features/project-data-source";
import { useAdaptiveRecentChanges, useOntologyInsight, useOpenVaultRevisionState } from "@/features/vault-ontology";
import { useLocalVaultState, useVaultSessionIdentityScope } from "@/entities/vault-session";
import { contentsOfFolder, plainDocumentCount } from "@/shared/lib/vault-folder/folder-contents";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { useGlobalSearchHotkey } from "../lib/use-global-search-hotkey";
import { stripLocalePrefix } from "@/shared/lib/navigation/nav-destination";
import { useSearchScreens } from "../model/use-search-screens";
import { useSearchTasks } from "../model/use-search-tasks";
import { GlobalSearch } from "./GlobalSearch";

// A stable fallback reference while insight loads, or GlobalSearch's useMemo invalidates every
// render.
const EMPTY_NODES: readonly KnowledgeGraphNode[] = Object.freeze([]);

export interface MountedGlobalSearchProps {
  onSelectNode?: (node: KnowledgeGraphNode) => void;
  onSelectProject?: (project: Project) => void;
  onSelectionFocus?: (keyboard: boolean) => void;
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  /**
   * Binds Cmd+K even when the caller owns the open state, so the lazily loaded dialog carries its
   * own key.
   */
  bindHotkey?: boolean;
  onMap?: boolean;
  onAskAgent?: (query: string) => void;
}

export function MountedGlobalSearch({
  onSelectNode,
  onSelectProject,
  onSelectionFocus,
  open: controlledOpen,
  onOpenChange,
  bindHotkey = false,
  onMap = false,
  onAskAgent,
}: MountedGlobalSearchProps) {
  const navigate = useNavigate({ from: '/$locale' });
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    if (isControlled) onOpenChange?.(next);
    else setInternalOpen(next);
  };
  const { insight } = useOntologyInsight();
  const nodes = insight?.nodes ?? EMPTY_NODES;
  const revisionState = useOpenVaultRevisionState(insight);
  const folderScope = useVaultSessionIdentityScope();
  const { projects } = useProjects();
  const { handle, manifest, example } = useLocalVaultState("handle", "manifest", "example");
  const screens = useSearchScreens(manifest ? contentsOfFolder(manifest).shape : null, example);
  const tasks = useSearchTasks(open);
  const isOnWork = useRouterState({ select: (state) => stripLocalePrefix(state.location.pathname) === "/work-status/" });
  const textSearchRoot = handle ? getTauriVaultRootPath(handle) ?? null : null;

  useGlobalSearchHotkey(open, setOpen, { disabled: isControlled && !bindHotkey });
  // The map's selection, which Relations reads, and the Git read Changed and Code changed wait on.
  const selected = useRouterState({ select: (state) => (state.location.search as Record<string, unknown>)[HOME_QUERY_KEYS.project] });
  const gitLook = useGitLook();
  const recent = useAdaptiveRecentChanges();

  return (
    <GlobalSearch
      onSelectionFocus={onSelectionFocus}
      onMap={onMap}
      selectedConceptId={onMap && typeof selected === "string" && selected !== "" ? selected : null}
      gitLook={gitLook}
      gitRead={onMap && !recent.reading}
      plainDocuments={plainDocumentCount(manifest)}
      onOpenDocuments={() => void navigate({ to: "/$locale/docs/" })}
      onOpenReview={() => void navigate({ to: "/$locale/changes/" })}
      screens={screens}
      tasks={tasks}
      leadsWithTasks={isOnWork}
      onOpenScreen={(address) => void navigate(address)}
      onAskAgent={onAskAgent}
      open={open}
      onOpenChange={setOpen}
      nodes={nodes}
      revisionState={revisionState}
      folderScope={folderScope}
      textSearchRoot={textSearchRoot}
      projects={projects}
      onSelectNode={(node) => {
        if (onSelectNode) {
          onSelectNode(node);
          return;
        }
        void navigate(ontologyNodeAddress(node.id));
      }}
      onSelectProject={(project) => {
        if (onSelectProject) {
          onSelectProject(project);
          return;
        }
        void navigate(projectDetailAddress(project.slug));
      }}
    />
  );
}
