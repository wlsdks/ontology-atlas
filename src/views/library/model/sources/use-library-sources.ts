import { useCallback, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useLocale, useTranslations } from "use-intl";
import { useVaultIdentityScope, type LocalVaultActions } from "@/entities/vault-session";
import type { VaultManifest } from "@/entities/docs-vault";
import {
  addSources,
  importSources,
  useSourceImportFeedback,
  forgetDeclinedCandidates,
  partitionByDeclined,
  readDeclinedCandidates,
  rememberDeclinedCandidates,
  reportAddedSources,
  reportAddSourcesFailure,
  reportCopiedSources,
  startSourceCopy,
  type CopyRequest,
  type NoticeUndo,
} from "@/features/library";
import type { SourceCandidate, SourceDiscoveryReport } from "@/shared/lib/vault-folder/native-vault/source-discovery-protocol";
import { discoverTauriSourceCandidates, revealTauriSourcesFolder } from "@/shared/lib/vault-folder/native-vault/tauri-library-sources";
import { revealTauriVaultFile } from "@/shared/lib/vault-folder/native-vault/tauri-vault-location";
import { nameOrder } from "@/shared/lib/locale-text/text-order";
import { useRevealFailure } from "@/shared/lib/failures/reveal-failure";
import { useToast } from "@/shared/ui";
import { hostFileManager } from "./file-manager";
import { addedSources, type AddedSource } from "./use-just-added";

/** A folder without a path on disk is not walked. */
const NOTHING_FOUND: SourceDiscoveryReport = { candidates: [], truncated: false, unreadableRoots: [], walkedRoots: [] };

/** Found files in the open folder lead; files only a bound code root holds stay a suggestion. */
function splitByRoot(candidates: readonly SourceCandidate[], openRoot: string) {
  const inFolder: SourceCandidate[] = [];
  const elsewhere: SourceCandidate[] = [];
  for (const candidate of candidates) (candidate.rootPath === openRoot ? inFolder : elsewhere).push(candidate);
  return { inFolder, elsewhere };
}

/** The first folder each file sits in below the open folder; a file at its top counts under its name. */
function folderCounts(candidates: readonly SourceCandidate[], folderName: string, locale: string) {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    const slash = candidate.relativePath.indexOf("/");
    const folder = slash < 0 ? folderName : candidate.relativePath.slice(0, slash).normalize("NFC");
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || nameOrder(locale)(a.name, b.name));
}

export function useLibrarySources({
  t, toast, localVault, handle, manifest, nativeVaultRootPath, busy, setBusy, onAdded, onCopied, noticeUndo,
}: {
  t: ReturnType<typeof useTranslations<"library">>;
  toast: ReturnType<typeof useToast>;
  localVault: Pick<LocalVaultActions, 'refresh'>;
  handle: FileSystemDirectoryHandle | null;
  manifest: VaultManifest | null;
  nativeVaultRootPath: string | null;
  busy: boolean;
  setBusy: Dispatch<SetStateAction<boolean>>;
  /** The copies that landed, once the folder lists them. */
  onAdded: (added: AddedSource[]) => void;
  /** The copies of a background copy that landed, once the folder lists them. */
  onCopied: (added: AddedSource[]) => void;
  noticeUndo: NoticeUndo;
}) {
  const vaultScope = useVaultIdentityScope();
  const [findOpen, setFindOpen] = useState(false);
  const [discovery, setDiscovery] = useState<SourceDiscoveryReport | null>(null);
  /** The folder's last answer: `discovery` goes blank while the dialog waits for the next one, and the page behind it does not. */
  const [listed, setListed] = useState<{ scope: string; report: SourceDiscoveryReport } | null>(null);
  const latestRun = useRef(0);
  const [declinedCount, setDeclinedCount] = useState(0);
  const importedSourceNames = useMemo(
    () => new Set((manifest?.sources ?? []).map((source) => source.name)),
    [manifest],
  );
  const openRoot = nativeVaultRootPath ?? "";
  const fileManager = hostFileManager();

  const { state: sourceImportFeedback, begin: beginSourceImport } = useSourceImportFeedback(nativeVaultRootPath);

  const handleAddFiles = useCallback(() => {
    if (!handle || busy) return;
    const feedback = beginSourceImport();
    setBusy(true);
    void addSources({
      vaultRootPath: nativeVaultRootPath,
      dialogTitle: t("sources.addTooltip"),
      onImportStart: feedback.importing,
    })
      .then(async (outcome) => {
        if (outcome.cancelled) { feedback.finish(outcome); return; }
        reportAddedSources(outcome, { t, toast }, { isAddedShown: true });
        await localVault.refresh();
        const added = addedSources(outcome.results);
        if (added.length > 0) onAdded(added);
        feedback.finish(outcome);
      })
      .catch((error: unknown) => {
        feedback.fail();
        reportAddSourcesFailure(error, { t, toast });
      })
      .finally(() => setBusy(false));
  }, [handle, busy, beginSourceImport, setBusy, nativeVaultRootPath, onAdded, t, toast, localVault]);

  const runDiscovery = useCallback(async () => {
    // Each read of the folder asks again: what it found may have been brought in, or become a concept.
    if (!handle || !manifest) return;
    const run = ++latestRun.current;
    const report = nativeVaultRootPath
      // A walk that fails has found nothing: the page goes on without it, and the next read asks again.
      ? await discoverTauriSourceCandidates(nativeVaultRootPath, handle.name).catch((error: unknown) => {
        console.warn("[library-sources] the folder's documents were not listed", error);
        return null;
      }) ?? NOTHING_FOUND
      : NOTHING_FOUND;
    // A later one speaks for the folder as it is now, or for another folder.
    if (run !== latestRun.current) return;
    const { fresh, declinedCount: hidden } = partitionByDeclined(report.candidates, readDeclinedCandidates(vaultScope));
    setDeclinedCount(hidden);
    setDiscovery({ ...report, candidates: fresh });
    setListed({ scope: vaultScope, report: { ...report, candidates: fresh } });
  }, [handle, manifest, nativeVaultRootPath, vaultScope]);

  const locale = useLocale();
  const found = useMemo(() => {
    const report = listed?.scope === vaultScope ? listed.report : null;
    const { inFolder, elsewhere } = splitByRoot(report?.candidates ?? [], openRoot);
    const inFolderSummary: FoundInFolderSummary | null = inFolder.length > 0
      ? { count: inFolder.length, truncated: report?.truncated ?? false, folders: folderCounts(inFolder, handle?.name ?? "", locale) }
      : null;
    return { isKnown: report !== null, inFolder, elsewhere, inFolderSummary };
  }, [listed, vaultScope, handle, locale, openRoot]);

  const handleFindDocuments = useCallback(() => {
    toast.dismiss();
    setDiscovery(null);
    setFindOpen(true);
    void runDiscovery();
  }, [runDiscovery, toast]);

  const handleShowFoundDocuments = useCallback(() => {
    toast.dismiss();
    setFindOpen(true);
  }, [toast]);

  /** Copies in the background; the toast and the refresh come when the last file lands. */
  const startCopy = useCallback((request: CopyRequest) => {
    void startSourceCopy(vaultScope, request.plan).then(async (job) => {
      if (!job) return;
      await localVault.refresh();
      const copied = addedSources(job.results);
      if (copied.length > 0) onCopied(copied);
      reportCopiedSources(job, { t, toast }, noticeUndo(request.plan.rootPath, job.id));
      void runDiscovery();
    });
  }, [localVault, noticeUndo, onCopied, runDiscovery, t, toast, vaultScope]);

  const copyRequestOf = useCallback((candidates: readonly SourceCandidate[]): CopyRequest | null => {
    if (!nativeVaultRootPath || candidates.length === 0) return null;
    const totalBytes = candidates.reduce((sum, candidate) => sum + candidate.size, 0);
    const plan = {
      rootPath: nativeVaultRootPath,
      skipped: [],
      paths: candidates.map((candidate) => `${candidate.rootPath}/${candidate.relativePath}`),
    };
    return { files: candidates.length, totalBytes, plan, holdsOpenFolder: [] };
  }, [nativeVaultRootPath]);

  const handleAddCandidates = useCallback(
    (chosen: SourceCandidate[], declined: SourceCandidate[]) => {
      if (!nativeVaultRootPath || chosen.length === 0) return;
      setBusy(true);
      rememberDeclinedCandidates(vaultScope, declined);
      void (async () => {
        try {
          const absolute = chosen.map((candidate) => `${candidate.rootPath}/${candidate.relativePath}`);
          const outcome = await importSources(nativeVaultRootPath, absolute);
          reportAddedSources(outcome, { t, toast }, { isAddedShown: true });
          setFindOpen(false);
          await localVault.refresh();
          const added = addedSources(outcome.results);
          if (added.length > 0) onAdded(added);
        } catch (error) {
          reportAddSourcesFailure(error, { t, toast });
        } finally {
          setBusy(false);
        }
      })();
    },
    [localVault, nativeVaultRootPath, onAdded, setBusy, t, toast, vaultScope],
  );

  const handleForgetDeclined = useCallback(() => {
    forgetDeclinedCandidates(vaultScope);
    setDeclinedCount(0);
    void runDiscovery();
  }, [runDiscovery, vaultScope]);

  const revealFailure = useRevealFailure();
  const revealFailed = useCallback((error: unknown) => {
    toast.show(revealFailure(error), "error");
  }, [revealFailure, toast]);

  const handleRevealSourcesFolder = useCallback(() => {
    if (nativeVaultRootPath) void revealTauriSourcesFolder(nativeVaultRootPath).catch(revealFailed);
  }, [nativeVaultRootPath, revealFailed]);

  /** Shows one file of the folder in the file manager. */
  const revealFile = useCallback(
    (path: string) => {
      if (nativeVaultRootPath) void revealTauriVaultFile(nativeVaultRootPath, path).catch(revealFailed);
    },
    [nativeVaultRootPath, revealFailed],
  );

  return {
    vaultScope, findOpen, setFindOpen, discovery, setDiscovery, declinedCount, setDeclinedCount,
    importedSourceNames, sourceImportFeedback, beginSourceImport, handleAddFiles, runDiscovery,
    handleFindDocuments, handleShowFoundDocuments, handleAddCandidates, handleForgetDeclined, revealFile,
    found, fileManager, startCopy, copyRequestOf, handleRevealSourcesFolder,
  };
}

/** The documents discovery found below the open folder, for the first-run offer to copy them in. */
export interface FoundInFolderSummary {
  count: number;
  /** Discovery stopped at its cap, so the count is a floor. */
  truncated: boolean;
  /** First folder below the open folder, by how many found files each holds. */
  folders: { name: string; count: number }[];
}
