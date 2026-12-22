import { useNavigate } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { FolderCode, ListChecks } from "lucide-react";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useMapEvidenceStates } from "@/features/vault-ontology";
import { ChromeSegment } from "@/shared/ui/controls/chrome-group";
import { useProjectSourceReadiness } from "../../model/project-source/use-unbound-project-source";
import { recheckLineState } from "./recheck-line-counts";
import { useToReviewCounts } from "./use-to-review-counts";

const NO_NODES: readonly KnowledgeGraphNode[] = [];

/**
 * The map's one line to Changes: how many concepts to recheck, or, while code was never compared,
 * the way to connect the code folder. Hidden when nothing is due and the evidence is measured. A
 * folder held only in memory (the bundled example, `vaultHandle` null) is read only: it still counts
 * what is due and opens Changes, but has no code folder to connect.
 */
export function MapRecheckLine({ nodes, vaultHandle, onSelectNode }: {
  nodes: readonly KnowledgeGraphNode[] | undefined;
  vaultHandle: FileSystemDirectoryHandle | null;
  onSelectNode: (nodeId: string) => void;
}) {
  const t = useTranslations("topology.recheckLine");
  const navigate = useNavigate({ from: "/$locale" });
  const evidence = useMapEvidenceStates({ nodes, enabled: true });
  const counts = useToReviewCounts(nodes, evidence);
  const state = recheckLineState(counts, evidence.availability);
  if (state.kind === "hidden") return null;
  if (state.kind === "unmeasured") return vaultHandle === null ? null : <ConnectCodeFolderSegment full={t("unmeasured")} short={t("connect")} nodes={nodes ?? NO_NODES} vaultHandle={vaultHandle} onSelectNode={onSelectNode} />;
  const full = t("due", { ...state.counts });
  return (
    <ChromeSegment
      onClick={() => void navigate({ to: "/$locale/changes/" })}
      aria-label={full}
      title={`${full}. ${t("raisedHint")}`}
      data-testid="topology-recheck-line"
      data-recheck-state="due"
      data-recheck-total={state.counts.total}
      icon={<ListChecks aria-hidden />}
      tone="secondary"
    >
      <FoldingText word={t("dueShort", { total: state.counts.total })} least={String(state.counts.total)} />
    </ChromeSegment>
  );
}

/**
 * Opens the project whose code folder is not connected, where its source picker sits; mounted only
 * while the line asks for it, so the map pays the sidecar read only then.
 */
function ConnectCodeFolderSegment({ full, short, nodes, vaultHandle, onSelectNode }: {
  full: string;
  short: string;
  nodes: readonly KnowledgeGraphNode[];
  vaultHandle: FileSystemDirectoryHandle;
  onSelectNode: (nodeId: string) => void;
}) {
  const readiness = useProjectSourceReadiness({ vaultHandle, nodes });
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
