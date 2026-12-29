import { useEffect, useEffectEvent, useMemo, useRef, useState, type Ref } from "react";
import { useTranslations } from "use-intl";

import { gitRepositoryCommit, type GitRepositoryCommit } from "@/shared/lib/git/repository/history";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { fileOfCommit, type PaneFile } from "../../model/pane-file";
import { useFileLines } from "../../model/use-file-lines";
import { CommitGithub } from "../github/CommitGithub";
import { NO_WORDS, type RowWords } from "../files/use-row-words";
import { ListNotice } from "../files/ListNotice";
import { fileTree, filesInOrder } from "../../lib/file-tree";
import { EMPTY_PAGE } from "../section-class";
import { CommitFiles } from "./CommitFiles";
import { CommitHeading } from "./CommitHeading";
import { LinesPane, type PaneHandle } from "./LinesPane";

/** One past commit: its words, its files and their lines. The one before stays until this one is read. */
export function CommitPane({ ref, vaultPath, hash, changedMeanwhile, takesBack, onOpen, onEscape, onClose = null, onGone }: {
  ref?: Ref<PaneHandle>;
  vaultPath: string;
  hash: string;
  /** Files that went in otherwise than they were shown: they are read first. */
  changedMeanwhile: readonly string[];
  /** One command takes this commit back, and nothing else: its heading says which. */
  takesBack: boolean;
  onOpen: (hash: string) => void;
  /** Leads the keyboard back to the list. */
  onEscape: () => void;
  /** `null` where the commit stands for nothing else to show. */
  onClose?: (() => void) | null;
  /** This repository no longer holds the commit. */
  onGone: () => void;
}) {
  const t = useTranslations("atlasGit");
  const [commit, setCommit] = useState<GitRepositoryCommit | null>(null);
  const [failedOn, setFailedOn] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const gone = useEffectEvent(onGone);
  useEffect(() => {
    let isOver = false;
    gitRepositoryCommit(vaultPath, hash).then(
      (answer) => {
        if (isOver) return;
        setFailedOn(null);
        if (answer) setCommit(answer);
        else gone();
      },
      (error: unknown) => {
        if (isOver) return;
        reportWebviewError("unhandledrejection", error);
        setFailedOn(hash);
      },
    );
    return () => {
      isOver = true;
    };
  }, [vaultPath, hash, tries]);

  if (failedOn === hash) {
    return (
      <div className={EMPTY_PAGE}>
        <ListNotice live onAgain={() => setTries(tries + 1)}>
          {t("stale.commits")}
        </ListNotice>
      </div>
    );
  }
  if (!commit) return <div className={EMPTY_PAGE} />;
  // While the next commit is read the one before stands here, and what is known of `hash` is not true of it.
  return <CommitRead key={commit.hash} ref={ref} vaultPath={vaultPath} commit={commit} changedMeanwhile={changedMeanwhile} takesBack={takesBack && commit.hash === hash} onOpen={onOpen} onEscape={onEscape} onClose={onClose} />;
}

function CommitRead({ ref, vaultPath, commit, changedMeanwhile, takesBack, onOpen, onEscape, onClose }: {
  ref?: Ref<PaneHandle>;
  vaultPath: string;
  commit: GitRepositoryCommit;
  changedMeanwhile: readonly string[];
  takesBack: boolean;
  onOpen: (hash: string) => void;
  /** Leads the keyboard back to the list. */
  onEscape: () => void;
  /** `null` where the commit stands for nothing else to show. */
  onClose: (() => void) | null;
}) {
  const t = useTranslations("atlasGit");
  const { files, titles, tree } = useMemo(() => {
    const all = commit.paths.map(fileOfCommit);
    const isFirst = new Set(changedMeanwhile);
    const first = all.filter((file) => isFirst.has(file.path));
    const chosen = all.filter((file) => !isFirst.has(file.path));
    const over = new Map<string, string>();
    if (first.length > 0) {
      over.set(first[0]!.path, t("commit.changedMeanwhile", { count: first.length }));
      if (chosen.length > 0) over.set(chosen[0]!.path, t("commit.chosenFiles", { count: chosen.length }));
    }
    // Read in the order they are listed in, folder by folder, unless what changed meanwhile comes first.
    const tree = first.length === 0 && all.length > 1 ? fileTree(all) : null;
    return { files: tree ? filesInOrder(tree) : [...first, ...chosen], titles: over, tree };
  }, [commit, changedMeanwhile, t]);
  const lines = useFileLines(vaultPath, commit.hash, 0);
  const paneRef = useRef<PaneHandle | null>(null);
  const [inView, setInView] = useState<string | null>(files[0]?.path ?? null);
  const wordsOf = (file: PaneFile): RowWords => {
    const happened = { added: t("docReaderFileNew"), deleted: t("docReaderFileDeleted"), renamed: t("docReaderFileRenamed"), modified: null, conflict: null };
    return { ...NO_WORDS, happened: happened[file.change] };
  };
  return (
    <LinesPane
      ref={(handle) => {
        paneRef.current = handle;
        if (typeof ref === "function") ref(handle);
        else if (ref) ref.current = handle;
      }}
      vaultPath={vaultPath}
      commit={commit.hash}
      label={commit.subject}
      files={files}
      lines={lines}
      top={
        <>
          <CommitHeading vaultPath={vaultPath} commit={commit} takesBack={takesBack} onOpen={onOpen} onClose={onClose} />
          <CommitGithub hash={commit.hash} />
        </>
      }
      chooser={tree ? (isBeside, folding) => <CommitFiles tree={tree} inView={inView} isBeside={isBeside} folding={folding} onFile={(path) => paneRef.current?.focusHeading(path)} /> : undefined}
      titleOver={(path) => titles.get(path) ?? null}
      startAt={null}
      tickOf={() => null}
      wordsOf={wordsOf}
      onInView={setInView}
      onEditor={() => {}}
      onEscape={onEscape}
    />
  );
}
