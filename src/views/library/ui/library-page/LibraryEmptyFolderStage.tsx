import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "use-intl";
import { CloudDownload, FolderOpen, Search, type LucideIcon } from "lucide-react";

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
import { Button } from "@/shared/ui";
import { TextPress } from "@/shared/ui/controls/text-press";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { AgentDoor } from "../agent/AgentDoor";
import { AddFilesButton } from "../first-run/AddFilesButton";
import { FoundDocuments, type NoteReader } from "../first-run/FoundDocuments";
import { FoundInFolder } from "../first-run/FoundInFolder";
import { LibraryUsageRows } from "../first-run/LibraryUsageRows";
import { NothingHereStage } from "../first-run/NothingHereStage";
import { OpenLines } from "../first-run/OpenLines";
import { LibraryHomePopover } from "../home/LibraryHomePopover";
import { LibraryHomeStrip } from "../home/LibraryHomeStrip";
import { emptyFolderView } from "../../model/sources/empty-folder-view";
import { useOpenLines } from "../../model/sources/use-open-lines";
import type { useLibrarySources } from "../../model/sources/use-library-sources";

/**
 * A folder without a source: what stands on the page is chosen from what the folder holds
 * (`emptyFolderView`), and files dropped anywhere on the window are copied in, whichever it is.
 * `wikiOnly` is its place in a wiki that has pages, where the index beside it already lists them.
 */
export function LibraryEmptyFolderStage({
  t, handle, nativeVaultRootPath, busy, openImport, onNoteVault, conversationDoor, toolsHost, sources, reader, folderStamp, agentConnected, agentChecking, wikiOnly = false,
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
  /** The title bar's end, while no other part of the page fills it. */
  toolsHost: HTMLElement | null;
  sources: ReturnType<typeof useLibrarySources>;
  reader: NoteReader;
  /** Changes when a file of the folder does. */
  folderStamp: unknown;
  agentConnected: boolean;
  /** The agent check has not answered yet: nothing on the stage may say whether one is connected. */
  agentChecking: boolean;
  wikiOnly?: boolean;
}) {
  const {
    runDiscovery, sourceImportFeedback, handleAddFiles, handleFindDocuments, handleShowFoundDocuments,
    found, fileManager, startCopy, copyRequestOf, handleRevealSourcesFolder, revealFile, vaultScope,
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
  const copyPicked = (picked: Parameters<typeof copyRequestOf>[0]) => {
    const next = copyRequestOf(picked);
    if (next) request(next);
  };

  const openLines = useOpenLines(wikiOnly ? null : nativeVaultRootPath, folderStamp);
  const view = wikiOnly ? "none" : emptyFolderView({
    found: found.isKnown ? found.inFolder.length : null,
    openLines: openLines && openLines.reduce((sum, { lines }) => sum + lines.length, 0),
  });

  const says = (
    <div data-testid="library-start-says" data-pending={agentChecking || undefined} aria-hidden={agentChecking || undefined} className={cn("transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)]", agentChecking && "opacity-0")}>
      {wikiOnly ? <p>{t("start.bodyWikiOnly")}</p> : null}
      {agentConnected || agentChecking ? (wikiOnly ? null : <p>{t("start.reads")}</p>) : (
        <p data-testid="library-start-agent-note">
          {t("start.agentLater")} <AgentDoor variant="link" testId="library-start-agent-door" />
        </p>
      )}
    </div>
  );
  const note = job || notice ? (
    <div className="flex w-full flex-col gap-2">
      {notice ? (
        <p data-testid="library-copy-notice" data-notice={notice.kind} role="status" className="text-body text-[color:var(--color-text-secondary)]">
          {notice.kind === "busy"
            ? t("drop.busy")
            : t("drop.holdsOpenFolder", { names: notice.names.map((name) => name.normalize("NFC")).join(", ") })}
        </p>
      ) : null}
      {job ? <SourceCopyLine job={job} onStop={() => stopSourceCopy(vaultScope)} onShowSkipped={() => setSkippedOpen(true)} t={t} /> : null}
    </div>
  ) : null;
  const importPress = (
    <TextPress
      onClick={(event) => {
        /* A click that did not focus the button (Safari) still needs a place for the dialog to return focus. */
        event.currentTarget.focus({ preventScroll: true });
        openImport();
      }}
      disabled={busy}
      data-testid="library-start-import"
      title={t("sources.importTooltip")}
    >
      {t("start.importFrom")}
    </TextPress>
  );
  const elsewhere = found.elsewhere.length > 0 ? (
    <p data-testid="library-found-elsewhere" className="mt-7 flex flex-wrap items-center justify-center gap-x-3 text-body text-[color:var(--color-text-tertiary)]">
      {t("start.found.title", { count: found.elsewhere.length, folders: [...new Set(found.elsewhere.map((candidate) => candidate.rootLabel))].join(", ") })}
      <TextPress onClick={handleShowFoundDocuments} disabled={busy} data-testid="library-found-elsewhere-see">{t("start.found.more", { count: found.elsewhere.length })}</TextPress>
    </p>
  ) : null;

  return (
    <div data-testid="library-empty-folder" data-view={view ?? undefined} data-over={over || undefined} aria-busy={view === null || undefined} className="flex min-h-0 min-w-0 flex-1">
      {wikiOnly ? null : <h1 className="sr-only">{t("workspace.title")}</h1>}
      {view === "found" ? (
        <FoundDocuments
          found={found}
          vaultScope={vaultScope}
          folderName={handle.name}
          fileManager={fileManager}
          reader={reader}
          over={over}
          says={says}
          note={note}
          busy={busy}
          copying={copying}
          onAdd={copyPicked}
          onAddFiles={handleAddFiles}
          addingFiles={sourceImportFeedback === "working"}
          onReveal={revealFile}
          t={t}
        />
      ) : null}
      {view === "few" ? (
        <OpenLines
          domains={openLines!}
          vaultScope={vaultScope}
          over={over}
          says={says}
          note={note}
          press={<AddFilesButton onPress={handleAddFiles} busy={busy || copying} feedback={sourceImportFeedback} t={t} />}
          aside={importPress}
          t={t}
        />
      ) : null}
      {view === "none" ? (
        <NothingHereStage
          isDrawn={!wikiOnly}
          title={t(over ? "start.drop.over" : "start.title")}
          says={says}
          press={(
            <>
              <AddFilesButton onPress={handleAddFiles} busy={busy || copying} feedback={sourceImportFeedback} t={t} />
              {importPress}
            </>
          )}
          note={note ?? t("start.dropHere")}
          below={(
            <>
              {found.inFolderSummary ? (
                <div className="mt-8 w-full">
                  <FoundInFolder
                    found={found.inFolderSummary}
                    folderName={handle.name}
                    busy={busy}
                    copying={copying}
                    onCopyAll={() => copyPicked(found.inFolder)}
                    onChoose={handleShowFoundDocuments}
                    t={t}
                  />
                </div>
              ) : null}
              {elsewhere}
            </>
          )}
          t={t}
        />
      ) : null}
      {over ? <DropEdge /> : null}
      {wikiOnly ? null : (
        <EmptyFolderTools
          host={toolsHost}
          conversationDoor={conversationDoor}
          folderName={handle.name}
          presses={[
            { id: "library-start-reveal", icon: FolderOpen, label: t("start.reveal", { fileManager }), onPress: handleRevealSourcesFolder },
            { id: "library-start-find-documents", icon: Search, label: t("sources.find"), onPress: handleFindDocuments, disabled: busy },
            // The other arrangements have it beside their act.
            ...(view === "found" ? [{ id: "library-start-import", icon: CloudDownload, label: t("start.importFrom"), onPress: openImport, disabled: busy }] : []),
          ]}
          t={t}
        />
      )}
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

/** While files are over the window: the edge of the whole sheet, title bar included. */
function DropEdge() {
  return (
    <div
      aria-hidden
      data-testid="library-drop-edge"
      className="pointer-events-none absolute inset-x-0 bottom-0 top-[calc(-1*var(--app-title-bar-height))] z-20 rounded-page border-2 border-[color:var(--color-indigo-focus-ring)]"
    />
  );
}

/** How to use, at the title bar's end: where the files live, what leaves, and the presses that go with them. */
function EmptyFolderTools({ host, conversationDoor, folderName, presses, t }: {
  host: HTMLElement | null;
  conversationDoor: ReactNode;
  folderName: string;
  presses: readonly { id: string; icon: LucideIcon; label: string; onPress: () => void; disabled?: boolean }[];
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const [isOpen, setOpen] = useState(false);
  const doorRef = useRef<HTMLButtonElement | null>(null);
  const questionsRef = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      {host ? createPortal(
        <LibraryHomeStrip
          doors={[{ id: "guide", label: t("home.guide"), onPress: () => setOpen((open) => !open), testId: "library-guide-open", open: isOpen }]}
          conversation={conversationDoor}
          workLine={null}
          guideAnchorRef={doorRef}
          questionsAnchorRef={questionsRef}
        />,
        host,
      ) : null}
      <LibraryHomePopover open={isOpen} onClose={close} anchorRef={doorRef} title={t("home.guide")} testId="library-guide-popover" t={t}>
        <LibraryUsageRows
          folderName={folderName}
          presses={presses.map(({ id, icon: Icon, label, onPress, disabled }) => (
            <Button
              key={id}
              variant="outline"
              size="xs"
              disabled={disabled}
              data-testid={id}
              onClick={() => {
                // What it opens gives the focus back to the door, which is still there.
                doorRef.current?.focus({ preventScroll: true });
                close();
                onPress();
              }}
            >
              <Icon size={ICON_SIZE.sm} aria-hidden />
              {label}
            </Button>
          ))}
          t={t}
        />
      </LibraryHomePopover>
    </>
  );
}
