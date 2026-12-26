import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import type { VaultDoc } from "@/entities/docs-vault";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { heldFolderOf, useOpenFolderManifest } from "@/entities/vault-session";
import { projectSlugsOfDocs } from "@/features/project-source-binding";
import { codeFolderOf, useCodeFolders } from "@/features/vault-ontology";
import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import type { ConceptCodeFolder } from "@/shared/lib/open-vault/evidence-protocol";
import type { ConceptCodeLink } from "@/shared/lib/project-source/concept-code-link";
import { pickConceptCodeFile } from "@/shared/lib/project-source/tauri-concept-code-file";
import { useConnectFolder } from "@/shared/lib/project-source/use-connect-folder";
import { folderName } from "@/shared/lib/work-status/work-tracks";
import type { TopologyNodeEditTarget } from "../../lib/authoring/topology-node-edit";

interface Options {
  node: Pick<KnowledgeGraphNode, "kind" | "projectIds"> | null;
  /** The concept's own document, or `null` where a person may not write it. */
  target: TopologyNodeEditTarget | null;
  /** The open folder in the app; `null` elsewhere. */
  vaultHandle: FileSystemDirectoryHandle | null;
  docs: readonly VaultDoc[];
  nodes: readonly KnowledgeGraphNode[];
  /** The cited file that left its path. */
  gonePath: string | null;
  savePath: (path: string | null, message: string) => Promise<void>;
}

/** The kinds whose document may carry `path:` (`docs/ONTOLOGY-ATLAS-SPEC.md` §2). */
const KINDS_WITH_A_FILE: ReadonlySet<string> = new Set(["capability", "element"]);

function stateOf(folder: ConceptCodeFolder | null): ConceptCodeLink["folder"] {
  if (folder === null) return "reading";
  if (folder.state !== "ready") return folder.state;
  return folder.isCompared ? "ready" : "uncompared";
}

/** Links the chosen concept to one code file by hand; `null` for a concept whose document takes none. */
export function useConceptCodeLink({ node, target, vaultHandle, docs, nodes, gonePath, savePath }: Options): ConceptCodeLink | null {
  const t = useTranslations("codeReader.link");
  const tFolder = useTranslations("codeFolder");
  const at = heldFolderOf(useOpenFolderManifest())?.identity ?? null;
  const slug = node && target && vaultHandle && KINDS_WITH_A_FILE.has(node.kind) ? target.vaultSlug : null;
  const written = target?.frontmatter.path;
  const own = typeof written === "string" && written.trim() !== "" ? written : null;
  const isWanted = own === null ? !Array.isArray(written) || written.length === 0 : own === gonePath;

  const folders = useCodeFolders(vaultHandle !== null);
  const folder = useMemo(() => (folders && slug !== null ? codeFolderOf(folders, slug) : null), [folders, slug]);

  const [refused, setRefused] = useState<{ slug: string; says: string } | null>(null);
  const [isPicking, setPicking] = useState(false);
  /** The concept Connect was pressed on: its failure is said there and nowhere else. */
  const [connectedFor, setConnectedFor] = useState<string | null>(null);
  /** Two presses before a render would open two file choosers. */
  const pressed = useRef(false);
  const { connect, busy: isConnecting, failed: isConnectFailed } = useConnectFolder({ vaultHandle, docs, nodes, pickerTitle: tFolder("pickerTitle") });
  const project = useMemo(() => {
    const containing = node?.projectIds[0];
    if (containing !== undefined) return containing;
    const all = projectSlugsOfDocs(docs);
    return all.length === 1 ? all[0]! : null;
  }, [node, docs]);

  const save = useCallback(
    // eslint-disable-next-line no-restricted-syntax -- a save that failed has said why in its own notice
    (path: string | null, message: string) => savePath(path, message).catch(() => undefined),
    [savePath],
  );
  const pick = useCallback(async () => {
    if (slug === null || at === null || folder?.state !== "ready" || pressed.current) return;
    pressed.current = true;
    setRefused(null);
    setPicking(true);
    try {
      const file = await pickConceptCodeFile(at, slug, t("pickerTitle"));
      if (file !== null && file.path !== own) await save(file.path, t(file.isCompared ? "linked" : "linkedOnly", { path: file.path }));
    } catch (error) {
      const code = failureCodeOf(error);
      const says = code === "code-reader-outside" ? t("outside", { folder: folderName(folder.root) })
        : code === "code-reader-secret" ? t("secret")
          : t("failed");
      setRefused({ slug, says });
    } finally {
      pressed.current = false;
      setPicking(false);
    }
  }, [at, folder, own, save, slug, t]);
  const connectFolder = useCallback(async () => {
    if (slug === null || project === null) return;
    setRefused(null);
    setConnectedFor(slug);
    await connect(project);
  }, [connect, project, slug]);

  if (slug === null) return null;
  const cannotConnect = isConnectFailed && connectedFor === slug && folder?.state !== "ready";
  return {
    own,
    isWanted,
    folder: stateOf(folder),
    refusal: refused?.slug === slug ? refused.says : cannotConnect ? tFolder("failed") : null,
    isBusy: isPicking || isConnecting,
    onPick: () => void pick(),
    onConnect: project === null ? undefined : () => void connectFolder(),
    onUnlink: own === null ? undefined : () => void save(null, t("unlinked", { path: own })),
  };
}
