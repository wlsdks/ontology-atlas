import { useEffect, useEffectEvent, useMemo, useRef, useState, type Ref } from "react";
import { useTranslations } from "use-intl";

import { gitRepositoryCommit, type GitRepositoryCommit } from "@/shared/lib/git/repository/history";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { fileOfCommit, type PaneFile } from "../../model/pane-file";
import { useFileLines } from "../../model/use-file-lines";
import { NO_WORDS, type RowWords } from "../files/use-row-words";
import { ListNotice } from "../files/ListNotice";
import { CommitHeading } from "./CommitHeading";
import { LinesPane, type PaneHandle } from "./LinesPane";

/** One past commit: its words, its files and their lines. The one before stays until this one is read. */
export function CommitPane({ ref, vaultPath, hash, changedMeanwhile, takesBack, onEscape, onGone }: {
  ref?: Ref<PaneHandle>;
  vaultPath: string;
  hash: string;
  /** Files that went in otherwise than they were shown: they are read first. */
  changedMeanwhile: readonly string[];
  /** One command takes this commit back, and nothing else: its heading says which. */
  takesBack: boolean;
  onEscape: () => void;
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
      <div className="min-w-0 flex-1 border-l border-[color:var(--color-border-soft)] @max-fold/page:border-l-0 bg-[color:var(--color-panel)]">
        <ListNotice live onAgain={() => setTries(tries + 1)}>
          {t("stale.commits")}
        </ListNotice>
      </div>
    );
  }
  if (!commit) return <div className="min-w-0 flex-1 border-l border-[color:var(--color-border-soft)] @max-fold/page:border-l-0 bg-[color:var(--color-panel)]" />;
  // While the next commit is read the one before stands here, and what is known of `hash` is not true of it.
  return <CommitRead key={commit.hash} ref={ref} vaultPath={vaultPath} commit={commit} changedMeanwhile={changedMeanwhile} takesBack={takesBack && commit.hash === hash} onEscape={onEscape} />;
}

function CommitRead({ ref, vaultPath, commit, changedMeanwhile, takesBack, onEscape }: {
  ref?: Ref<PaneHandle>;
  vaultPath: string;
  commit: GitRepositoryCommit;
  changedMeanwhile: readonly string[];
  takesBack: boolean;
  onEscape: () => void;
}) {
  const t = useTranslations("atlasGit");
  const { files, titles } = useMemo(() => {
    const all = commit.paths.map(fileOfCommit);
    const isFirst = new Set(changedMeanwhile);
    const first = all.filter((file) => isFirst.has(file.path));
    const chosen = all.filter((file) => !isFirst.has(file.path));
    const over = new Map<string, string>();
    if (first.length > 0) {
      over.set(first[0]!.path, t("commit.changedMeanwhile", { count: first.length }));
      if (chosen.length > 0) over.set(chosen[0]!.path, t("commit.chosenFiles", { count: chosen.length }));
    }
    return { files: [...first, ...chosen], titles: over };
  }, [commit, changedMeanwhile, t]);
  const lines = useFileLines(vaultPath, commit.hash, 0);
  const paneRef = useRef<PaneHandle | null>(null);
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
      top={<CommitHeading commit={commit} listsFiles={titles.size === 0} takesBack={takesBack} onFile={(path) => paneRef.current?.focusHeading(path)} />}
      titleOver={(path) => titles.get(path) ?? null}
      startAt={null}
      tickOf={() => null}
      wordsOf={wordsOf}
      onInView={() => {}}
      onEditor={() => {}}
      onEscape={onEscape}
    />
  );
}
