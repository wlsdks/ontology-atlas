import { useId, useMemo, type KeyboardEvent, type ReactNode } from "react";
import type { useTranslations } from "use-intl";
import { File, FileText, FolderOpen } from "lucide-react";

import { formatSourceBytes, type VaultDoc } from "@/entities/docs-vault";
import { DocsVaultViewer } from "@/widgets/docs-vault";
import { cn } from "@/shared/lib/cn";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import type { SourceCandidate } from "@/shared/lib/vault-folder/native-vault/source-discovery-protocol";
import { Button, Checkbox } from "@/shared/ui";
import { RowList } from "@/shared/ui/controls/row-list";
import { TextPress } from "@/shared/ui/controls/text-press";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { candidatePath, isTicked, NOTHING_TURNED, withAllInFolder, withTurned, type TurnedTicks } from "../../model/sources/found-picks";
import type { FileManager } from "../../model/sources/file-manager";
import type { useLibrarySources } from "../../model/sources/use-library-sources";
import { EmptyFolderPanes, ListGroup, rowClass } from "./EmptyFolderPanes";
import { SourceAsk } from "./SourceAsk";

type LibraryT = ReturnType<typeof useTranslations<"library">>;

/** What draws a note of the open folder. */
export interface NoteReader {
  docs: readonly VaultDoc[];
  vaultSlugs: Set<string>;
  getDocContent: ((slug: string) => Promise<string>) | undefined;
  resolveImage: ((path: string) => Promise<string | null>) | undefined;
  openDocument: (slug: string) => void;
}

/** Documents the folder already holds: each read on the sheet, and ticked in the list to be copied in. */
export function FoundDocuments({ found, vaultScope, folderName, fileManager, reader, over, says, note, busy, copying, onAdd, onAddFiles, addingFiles, onReveal, t }: {
  found: ReturnType<typeof useLibrarySources>["found"];
  vaultScope: string;
  folderName: string;
  fileManager: FileManager;
  reader: NoteReader;
  over: boolean;
  says: ReactNode;
  note: ReactNode;
  busy: boolean;
  copying: boolean;
  onAdd: (picked: SourceCandidate[]) => void;
  onAddFiles: () => void;
  addingFiles: boolean;
  onReveal: (relativePath: string) => void;
  t: LibraryT;
}) {
  const { inFolder, elsewhere } = found;
  const [turned, setTurned] = useArrivalMemory<TurnedTicks>(`library-found-ticks:${vaultScope}`, NOTHING_TURNED);
  const [chosenPath, choose] = useArrivalMemory<string | null>(`library-found-chosen:${vaultScope}`, null);
  const docsByPath = useMemo(() => new Map(reader.docs.map((doc) => [`${doc.slug}.md`.normalize("NFC"), doc] as const)), [reader.docs]);
  const docOf = (candidate: SourceCandidate, isInFolder: boolean) => (isInFolder ? docsByPath.get(candidate.relativePath.normalize("NFC")) ?? null : null);
  const nameOf = (candidate: SourceCandidate, isInFolder: boolean) => docOf(candidate, isInFolder)?.title || candidate.name.normalize("NFC");

  const rows = [
    ...inFolder.map((candidate) => ({ candidate, isInFolder: true })),
    ...elsewhere.map((candidate) => ({ candidate, isInFolder: false })),
  ];
  const chosen = rows.find(({ candidate }) => candidatePath(candidate) === chosenPath) ?? rows[0]!;
  const picked = rows.filter(({ candidate, isInFolder }) => isTicked(candidate, isInFolder, turned)).map(({ candidate }) => candidate);
  const isAllLeft = !inFolder.some((candidate) => isTicked(candidate, true, turned));
  const groupId = useId();
  const count = found.inFolderSummary?.truncated ? `${inFolder.length}+` : inFolder.length;
  const codeFolders = [...new Set(elsewhere.map((candidate) => candidate.rootLabel))];

  const rowOf = (candidate: SourceCandidate, isInFolder: boolean) => {
    const path = candidatePath(candidate);
    return (
      <DocumentRow
        key={path}
        path={path}
        name={nameOf(candidate, isInFolder)}
        tooltip={candidate.relativePath.normalize("NFC")}
        bytes={formatSourceBytes(candidate.size)}
        isOpen={path === candidatePath(chosen.candidate)}
        isPicked={isTicked(candidate, isInFolder, turned)}
        disabled={copying}
        onOpen={() => choose(path)}
        onTurn={() => setTurned(withTurned(turned, candidate))}
        t={t}
      />
    );
  };
  const walk = (row: HTMLElement) => choose(row.dataset.row!);

  const doc = docOf(chosen.candidate, chosen.isInFolder);
  const chosenName = nameOf(chosen.candidate, chosen.isInFolder);
  const chosenFile = chosen.candidate.relativePath.normalize("NFC");
  const isReadable = doc !== null && reader.getDocContent !== undefined;
  const openLinked = (slug: string) => {
    const linked = inFolder.find((candidate) => docOf(candidate, true)?.slug === slug);
    if (linked) choose(candidatePath(linked));
    else reader.openDocument(slug);
  };
  const Mark = isReadable ? FileText : File;

  return (
    <EmptyFolderPanes
      title={t("found.pick.title")}
      body={t("found.pick.body")}
      listName="files"
      count={count}
      listScrollKey={`library-found-list:${vaultScope}`}
      scrollKey={`library-found-text:${candidatePath(chosen.candidate)}`}
      textName={chosenName}
      list={(
        <div className="flex flex-col gap-4">
          <div>
            <ListGroup
              id={groupId}
              count={count}
              action={(
                <TextPress data-testid="library-found-all" disabled={copying} onClick={() => setTurned(withAllInFolder(turned, inFolder, isAllLeft))}>
                  {t(isAllLeft ? "found.pick.takeAll" : "found.pick.leaveAll")}
                </TextPress>
              )}
            >
              {t("found.pick.group")}
            </ListGroup>
            <RowList label={t("found.pick.group")} testId="library-found-documents" className="gap-px" onWalk={walk}>
              {inFolder.map((candidate) => rowOf(candidate, true))}
            </RowList>
            {found.inFolderSummary?.truncated ? <p className="px-3 pt-2 text-label text-[color:var(--color-text-tertiary)]">{t("find.truncated")}</p> : null}
          </div>
          {codeFolders.map((folder) => {
            const candidates = elsewhere.filter((candidate) => candidate.rootLabel === folder);
            return (
              <div key={folder} data-testid="library-found-code-folder">
                <ListGroup id={`${groupId}-${folder}`} count={candidates.length}>{folder}</ListGroup>
                <RowList label={folder} className="gap-px" onWalk={walk}>
                  {candidates.map((candidate) => rowOf(candidate, false))}
                </RowList>
              </div>
            );
          })}
        </div>
      )}
      head={(
        <>
          <Mark size={ICON_SIZE.lg} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
          <h2 className="min-w-0 truncate text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{chosenName}</h2>
          {chosenFile === chosenName ? null : <span title={chosenFile} className="min-w-0 shrink-2 truncate font-terminal text-label text-[color:var(--color-text-tertiary)]">{chosenFile}</span>}
        </>
      )}
    >
      <SourceAsk
        title={over ? t("start.drop.over") : picked.length > 0 ? t("found.pick.ask", { count: picked.length }) : t("found.pick.askNone")}
        says={says}
        press={(
          <Button size="md" disabled={busy || picked.length === 0} busy={copying} busyLabel={t("found.copying")} onClick={() => onAdd(picked)} data-testid="library-found-copy-all">
            {t("find.add", { count: picked.length })}
          </Button>
        )}
        note={note ?? t("found.pick.where", { folder: folderName })}
        aside={<TextPress data-testid="library-start-add-files" disabled={busy || copying} busy={addingFiles} onClick={onAddFiles}>{t("found.pick.otherFiles")}</TextPress>}
      />
      {isReadable ? (
        /* The reader brings a column and margins of its own; here its text stands on the card's text edge. */
        <div className="-mx-10 -mt-10 [--measure-doc-column:100%] [--measure-prose:100%]">
          <DocsVaultViewer
            key={doc.slug}
            doc={doc}
            vaultSlugs={reader.vaultSlugs}
            onNavigate={openLinked}
            getDocContent={reader.getDocContent}
            resolveImage={reader.resolveImage}
            onConceptNavigate={reader.openDocument}
          />
        </div>
      ) : (
        <div data-testid="library-found-facts">
          <h3 className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{chosen.candidate.name.normalize("NFC")}</h3>
          <dl className="mt-3 grid grid-cols-[6rem_minmax(0,1fr)] gap-y-1.5 text-body [&>dt]:text-[color:var(--color-text-tertiary)] [&>dd]:text-[color:var(--color-text-secondary)]">
            <dt>{t("found.pick.format")}</dt>
            <dd>{chosen.candidate.extension.toUpperCase()}</dd>
            <dt>{t("found.pick.size")}</dt>
            <dd className="tabular-nums">{formatSourceBytes(chosen.candidate.size)}</dd>
            {chosen.isInFolder ? null : (
              <>
                <dt>{t("found.pick.folder")}</dt>
                <dd className="[overflow-wrap:anywhere]">{chosen.candidate.rootLabel}/{chosenFile}</dd>
              </>
            )}
          </dl>
          {chosen.isInFolder ? (
            <Button variant="outline" size="sm" className="mt-4" data-testid="library-found-reveal" onClick={() => onReveal(chosen.candidate.relativePath)}>
              <FolderOpen size={ICON_SIZE.md} aria-hidden />
              {t("start.reveal", { fileManager })}
            </Button>
          ) : null}
        </div>
      )}
    </EmptyFolderPanes>
  );
}

/** Two targets: the tick, and the row, which opens the document. From the row Space ticks, so the keyboard stands on one of them. */
function DocumentRow({ path, name, tooltip, bytes, isOpen, isPicked, disabled, onOpen, onTurn, t }: {
  path: string;
  name: string;
  tooltip: string;
  bytes: string;
  isOpen: boolean;
  isPicked: boolean;
  disabled: boolean;
  onOpen: () => void;
  onTurn: () => void;
  t: LibraryT;
}) {
  const tickOnSpace = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== " ") return;
    // Also on its way up, which would press the row.
    event.preventDefault();
    if (event.type === "keydown" && !event.repeat && !disabled) onTurn();
  };
  return (
    <li className="relative flex min-w-0">
      <span className="absolute inset-y-0 left-0 z-10 flex items-center pl-3">
        <Checkbox tone="quiet" tabIndex={-1} aria-label={t("found.pick.tick", { name })} checked={isPicked} disabled={disabled} onChange={onTurn} />
      </span>
      <button
        type="button"
        data-row={path}
        data-picked={isPicked || undefined}
        aria-current={isOpen || undefined}
        aria-label={`${name}, ${bytes}, ${t(isPicked ? "found.pick.taken" : "found.pick.left")}`}
        aria-keyshortcuts="Space"
        tabIndex={isOpen ? 0 : -1}
        title={name === tooltip ? name : `${name}\n${tooltip}`}
        onClick={onOpen}
        onKeyDown={tickOnSpace}
        onKeyUp={tickOnSpace}
        className={cn(rowClass(isOpen), "pl-9.5")}
      >
        <span className={cn("min-w-0 flex-1 truncate text-body", isOpen ? "text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-secondary)]")}>{name}</span>
        <span className="shrink-0 text-label tabular-nums text-[color:var(--color-text-tertiary)]">{bytes}</span>
      </button>
    </li>
  );
}
