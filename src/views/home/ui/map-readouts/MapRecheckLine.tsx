import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { FolderCode, ListChecks } from "lucide-react";
import { buildReviewQueue, type ReviewQueueRow, type VaultDoc } from "@/entities/docs-vault";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useMapEvidenceStates } from "@/features/vault-ontology";
import { parseFrontmatter } from "@/shared/lib/vault-document/parse-frontmatter";
import { ChromeSegment } from "@/shared/ui/controls/chrome-group";
import { useProjectSourceReadiness } from "../../model/project-source/use-unbound-project-source";
import { recheckLineCounts, recheckLineState } from "./recheck-line-counts";

const NO_NODES: readonly KnowledgeGraphNode[] = [];

function reviewMarksKey(docs: readonly VaultDoc[]): string {
  const marks: string[] = [];
  for (const doc of docs) {
    const fm = doc.frontmatter ?? {};
    if (fm.review_state === undefined) continue;
    marks.push([doc.slug, doc.mtime ?? doc.updatedAt, fm.review_state, fm.reviewed_digest].map(String).join("\0"));
  }
  return marks.join("\u0001");
}

/** The folder's review queue by the rule Documents uses; null until the first read answers. */
function useReviewRows(docs: readonly VaultDoc[], fileHandles: ReadonlyMap<string, FileSystemFileHandle>): ReviewQueueRow[] | null {
  const key = useMemo(() => reviewMarksKey(docs), [docs]);
  const [rows, setRows] = useState<ReviewQueueRow[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const marked = docs.filter((doc) => doc.frontmatter?.review_state !== undefined);
    void buildReviewQueue(marked, async (slug) => {
      const raw = await fileHandles.get(slug)?.getFile().then((file) => file.text()).catch(() => null) ?? null;
      return raw === null ? null : parseFrontmatter(raw).body;
    }).then((next) => {
      if (!cancelled) setRows(next);
    });
    return () => {
      cancelled = true;
    };
  }, [key, docs, fileHandles]);
  return rows;
}

/**
 * The map's one line to Changes: how many concepts to recheck, or, while code was never compared,
 * the way to connect the code folder. Hidden when nothing is due and the evidence is measured. A
 * folder held only in memory (the bundled example, `vaultHandle` null) is read only: it still counts
 * what is due and opens Changes, but has no code folder to connect.
 */
export function MapRecheckLine({ docs, fileHandles, nodes, vaultHandle, onSelectNode }: {
  docs: readonly VaultDoc[];
  fileHandles: ReadonlyMap<string, FileSystemFileHandle>;
  nodes: readonly KnowledgeGraphNode[] | undefined;
  vaultHandle: FileSystemDirectoryHandle | null;
  onSelectNode: (nodeId: string) => void;
}) {
  const t = useTranslations("topology.recheckLine");
  const navigate = useNavigate({ from: "/$locale" });
  const evidence = useMapEvidenceStates({ nodes, enabled: true });
  const reviewRows = useReviewRows(docs, fileHandles);
  const counts = useMemo(
    () => (reviewRows === null ? null : recheckLineCounts(nodes ?? NO_NODES, reviewRows, evidence.stalePaths)),
    [nodes, reviewRows, evidence.stalePaths],
  );
  const state = recheckLineState(counts, evidence.availability);
  if (state.kind === "hidden") return null;
  if (state.kind === "unmeasured") return vaultHandle === null ? null : <ConnectCodeFolderSegment full={t("unmeasured")} short={t("connect")} nodes={nodes ?? NO_NODES} vaultHandle={vaultHandle} onSelectNode={onSelectNode} />;
  const full = t("due", { ...state.counts });
  return (
    <ChromeSegment
      onClick={() => void navigate({ to: "/$locale/changes/" })}
      aria-label={full}
      title={full}
      data-testid="topology-recheck-line"
      data-recheck-state="due"
      data-recheck-total={state.counts.total}
      icon={<ListChecks aria-hidden />}
      tone="secondary"
    >
      <ToolbarWidthText full={full} short={t("dueShort", { total: state.counts.total })} least={String(state.counts.total)} />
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
      <ToolbarWidthText full={full} short={short} least={null} />
    </ChromeSegment>
  );
}

/**
 * The whole line where the toolbar has room for it beside the agent surface, a short form where it has
 * less, and only the count (or the icon) where it has least. It never hides: it is the map's entry to
 * Changes. Below 44rem the search label has folded to its icon, which frees the count's room, so the
 * agent surface keeps the top row at the app's smallest window with the concept list open.
 */
function ToolbarWidthText({ full, short, least }: { full: string; short: string; least: string | null }) {
  return (
    <>
      <span aria-hidden className="hidden @min-[60rem]/map-toolbar:inline">{full}</span>
      <span aria-hidden className="hidden @min-[50rem]/map-toolbar:inline @min-[60rem]/map-toolbar:hidden">{short}</span>
      {least !== null ? <span aria-hidden className="tabular-nums @min-[50rem]/map-toolbar:hidden">{least}</span> : null}
    </>
  );
}
