import { useNavigate } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { FolderCode, ListChecks } from "lucide-react";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { hasUnreadCodeFolder, useCodeFolders, useMapEvidenceStates, useToReviewCounts, useUntoldPhrase } from "@/features/vault-ontology";
import { ChromeSegment } from "@/shared/ui/controls/chrome-group";
import type { ProjectSourceReadiness } from "../../model/project-source/use-unbound-project-source";
import { recheckLineState } from "./recheck-line-counts";

const NO_NODES: readonly KnowledgeGraphNode[] = [];

/**
 * The map's one line to Changes: how many concepts to recheck, or, while code was never compared,
 * the way to connect the code folder. With nothing due it says how many could not be told, and is hidden
 * once every one was. A
 * folder held only in memory (the bundled example, `vaultHandle` null) is read only: it still counts
 * what is due and opens Changes, but has no code folder to connect.
 */
export function MapRecheckLine({ nodes, vaultHandle, readiness, onSelectNode }: {
  nodes: readonly KnowledgeGraphNode[] | undefined;
  vaultHandle: FileSystemDirectoryHandle | null;
  readiness: ProjectSourceReadiness;
  onSelectNode: (nodeId: string) => void;
}) {
  const t = useTranslations("topology.recheckLine");
  const untoldPhrase = useUntoldPhrase();
  const navigate = useNavigate({ from: "/$locale" });
  const evidence = useMapEvidenceStates({ nodes, enabled: true });
  const counts = useToReviewCounts(nodes, evidence);
  const folders = useCodeFolders(vaultHandle !== null);
  const state = recheckLineState(counts, evidence.availability, readiness.state, folders && hasUnreadCodeFolder(folders));
  if (state.kind === "hidden") return null;
  if (state.kind === "unmeasured") return vaultHandle === null ? null : <ConnectCodeFolderSegment full={t("unmeasured")} short={t("connect")} nodes={nodes ?? NO_NODES} readiness={readiness} onSelectNode={onSelectNode} />;
  const untold = state.untold > 0 ? untoldPhrase(state.untold) : null;
  const total = state.kind === "due" ? state.total : null;
  const said = [state.kind === "due" ? t("due", { total: state.total, changed: state.changed, raised: state.raised }) : null, untold].filter((part) => part !== null).join(". ");
  return (
    <ChromeSegment
      onClick={() => void navigate({ to: "/$locale/changes/" })}
      aria-label={said}
      title={`${said}. ${t("opensReview")}`}
      data-testid="topology-recheck-line"
      data-recheck-state={state.kind}
      data-recheck-total={total ?? undefined}
      icon={<ListChecks aria-hidden />}
      tone="secondary"
    >
      <FoldingText word={total === null ? said : t("dueShort", { total })} least={total === null ? null : String(total)} />
    </ChromeSegment>
  );
}

/** Opens the project whose code folder is not connected, where its source picker sits. */
function ConnectCodeFolderSegment({ full, short, nodes, readiness, onSelectNode }: {
  full: string;
  short: string;
  nodes: readonly KnowledgeGraphNode[];
  readiness: ProjectSourceReadiness;
  onSelectNode: (nodeId: string) => void;
}) {
  const target = readiness.unbound?.nodeId ?? nodes.find((node) => node.kind === "project")?.id ?? null;
  if (target === null) return null;
  return (
    <ChromeSegment
      onClick={() => onSelectNode(target)}
      aria-label={full}
      title={full}
      data-testid="topology-recheck-line"
      data-recheck-state="unmeasured"
      icon={<FolderCode aria-hidden />}
      tone="secondary"
    >
      <FoldingText word={short} least={null} />
    </ChromeSegment>
  );
}

/**
 * The line's short words, and only the count (or the icon) once the toolbar folds them. It never
 * hides: it is the map's entry to Review.
 */
function FoldingText({ word, least }: { word: string; least: string | null }) {
  return (
    <>
      <span aria-hidden className="group-data-[toolbar-folded~=recheck-word]/map-toolbar:hidden">{word}</span>
      {least !== null ? <span aria-hidden className="hidden tabular-nums group-data-[toolbar-folded~=recheck-word]/map-toolbar:inline">{least}</span> : null}
    </>
  );
}
