import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import {
  copyNeedsConfirm,
  dismissSourceCopy,
  LargeCopyConfirm,
  SkippedFilesDialog,
  SourceCopyLine,
  stopSourceCopy,
  useSourceCopy,
  useSourceDrop,
  type CopyRequest,
} from "@/features/library";

import { cn } from "@/shared/lib/cn";
import type { NoteVaultPick } from "@/shared/lib/vault-folder/native-vault/note-vault-protocol";

import { AgentDoor } from "../agent/AgentDoor";
import { FoundInFolder } from "../first-run/FoundInFolder";
import { FoundSuggestion } from "../first-run/FoundSuggestion";
import { LibraryStartStage } from "../first-run/LibraryStartStage";
import stageStyles from "../first-run/library-start-stage.module.css";
import { SourceDropArea } from "../first-run/SourceDropArea";
import type { useLibrarySources } from "../../model/sources/use-library-sources";

export function LibraryEmptyFolderStage({
  t, handle, nativeVaultRootPath, busy, openImport, onNoteVault, conversationDoor, sources, agentName, agentConnected, agentChecking, wikiOnly = false,
}: {
  t: ReturnType<typeof useTranslations<"library">>;
  handle: FileSystemDirectoryHandle;
  nativeVaultRootPath: string | null;
  busy: boolean;
  openImport: () => void;
  /** A dropped note vault, for the import dialog's confirm; nothing is copied before it. */
  onNoteVault: (vault: NoteVaultPick) => void;
  /** The way back into a conversation started from this stage, while its dock is put away. */
  conversationDoor: ReactNode;
  sources: ReturnType<typeof useLibrarySources>;
  agentName: string | null;
  agentConnected: boolean;
  /** The agent check has not answered yet: nothing on the stage may say whether one is connected. */
  agentChecking: boolean;
  wikiOnly?: boolean;
}) {
  const {
    runDiscovery, sourceImportFeedback, handleAddFiles, handleFindDocuments, handleShowFoundDocuments,
    found, fileManager, startCopy, copyAllRequest, handleHideSuggestion, handleAddCandidates,
    handleRevealSourcesFolder, vaultScope,
  } = sources;
  /* Names, formats and sizes only, in the folders the dialog would walk; nothing is copied before a pick. */
  useEffect(() => {
    void runDiscovery();
  }, [runDiscovery]);

  const [confirming, setConfirming] = useState<CopyRequest | null>(null);
  const [skippedOpen, setSkippedOpen] = useState(false);
  const job = useSourceCopy(vaultScope);
  const copying = job?.phase === "copying";
  /** What a drop could not do, said where the copy line speaks; the next drop replaces it. */
  const [notice, setNotice] = useState<{ kind: "busy" } | { kind: "holdsOpenFolder"; names: string[] } | null>(null);

  const request = useCallback((next: CopyRequest) => {
    // One import per open folder: a second would race the first for free names.
    if (busy || copying) {
      setNotice({ kind: "busy" });
      return;
    }
    setNotice(next.holdsOpenFolder.length > 0 ? { kind: "holdsOpenFolder", names: next.holdsOpenFolder } : null);
    if (next.files === 0 && next.plan.skipped.length === 0) return;
    dismissSourceCopy(vaultScope);
    if (copyNeedsConfirm(next.files, next.totalBytes)) setConfirming(next);
    else startCopy(next);
  }, [busy, copying, startCopy, vaultScope]);
  const noteVault = useCallback((vault: NoteVaultPick) => {
    if (busy || copying) {
      setNotice({ kind: "busy" });
      return;
    }
    setNotice(null);
    onNoteVault(vault);
  }, [busy, copying, onNoteVault]);
  const { over } = useSourceDrop({ nativeRootPath: nativeVaultRootPath, onRequest: request, onNoteVault: noteVault });

  const agentNote = agentConnected || agentChecking ? null : (
    <p data-testid="library-start-agent-note" className={cn(stageStyles.row, "motion-stagger-fade text-body text-[color:var(--color-text-tertiary)]")}>
      <span>{t("start.noAgent")}</span>
      <AgentDoor variant="link" label={t("start.noAgentLink")} testId="library-start-agent-door" />
    </p>
  );

  return (
    <div className={cn(stageStyles.pane, "relative flex min-h-0 min-w-0 flex-1 overflow-auto px-5 py-6")}>
      <LibraryStartStage
        folderName={handle.name}
        fileManager={fileManager}
        agentName={agentConnected ? agentName : null}
        agentPending={agentChecking}
        agentNote={agentNote}
        wikiOnly={wikiOnly}
        busy={busy}
        foundShown={found.inFolderSummary !== null}
        found={found.inFolderSummary ? (
          <FoundInFolder
            found={found.inFolderSummary}
            folderName={handle.name}
            busy={busy || copying}
            onCopyAll={() => {
              const next = copyAllRequest();
              if (next) request(next);
            }}
            onChoose={handleShowFoundDocuments}
            t={t}
          />
        ) : null}
        dropArea={(
          <SourceDropArea
            over={over}
            busy={busy || copying}
            onAddFiles={handleAddFiles}
            addFilesFeedback={sourceImportFeedback}
            line={job || notice ? (
              <>
                {notice ? (
                  <p data-testid="library-copy-notice" data-notice={notice.kind} role="status" className="text-body text-[color:var(--color-text-secondary)]">
                    {notice.kind === "busy"
                      ? t("drop.busy")
                      : t("drop.holdsOpenFolder", { names: notice.names.map((name) => name.normalize("NFC")).join(", ") })}
                  </p>
                ) : null}
                {job ? (
                  <SourceCopyLine job={job} onStop={() => stopSourceCopy(vaultScope)} onShowSkipped={() => setSkippedOpen(true)} t={t} />
                ) : null}
              </>
            ) : null}
            t={t}
          />
        )}
        suggestion={found.elsewhere.length > 0 ? (
          <FoundSuggestion
            candidates={found.elsewhere}
            busy={busy || copying}
            onAdd={(shown) => handleAddCandidates(shown, [])}
            onHide={handleHideSuggestion}
            onSeeAll={handleShowFoundDocuments}
            t={t}
          />
        ) : null}
        onFindDocuments={handleFindDocuments}
        onImportFromService={openImport}
        onReveal={handleRevealSourcesFolder}
        t={t}
      />
      {conversationDoor ? <div className="absolute right-5 top-4">{conversationDoor}</div> : null}
      <LargeCopyConfirm
        request={confirming}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming) startCopy(confirming);
          setConfirming(null);
        }}
        t={t}
      />
      <SkippedFilesDialog job={job} open={skippedOpen} onClose={() => setSkippedOpen(false)} t={t} />
    </div>
  );
}
