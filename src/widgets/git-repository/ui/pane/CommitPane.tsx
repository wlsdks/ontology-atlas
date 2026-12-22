import { useEffect, useEffectEvent, useMemo, useRef, useState, type Ref } from "react";
import { useTranslations } from "use-intl";

import { gitRepositoryCommit, type GitRepositoryCommit } from "@/shared/lib/git/repository/history";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { fileOfCommit, type PaneFile } from "../../model/pane-file";
import { useFileLines } from "../../model/use-file-lines";
import type { RowWords } from "../files/use-row-words";
import { ListNotice } from "../files/ListNotice";
import { CommitHeading } from "./CommitHeading";
import { LinesPane, type PaneHandle } from "./LinesPane";

const NO_WORDS: RowWords = { reason: null, shortReason: null, happened: null, instead: null };

/** One past commit: its words, its files and their lines. The one before stays until this one is read. */
export function CommitPane({ ref, vaultPath, hash, onEscape, onGone }: {
  ref?: Ref<PaneHandle>;
  vaultPath: string;
  hash: string;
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
      <div className="min-w-0 flex-1 border-l border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]">
        <ListNotice live onAgain={() => setTries(tries + 1)}>
          {t("stale.commits")}
        </ListNotice>
      </div>
    );
  }
  if (!commit) return <div className="min-w-0 flex-1 border-l border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]" />;
  return <CommitRead key={commit.hash} ref={ref} vaultPath={vaultPath} commit={commit} onEscape={onEscape} />;
}

function CommitRead({ ref, vaultPath, commit, onEscape }: { ref?: Ref<PaneHandle>; vaultPath: string; commit: GitRepositoryCommit; onEscape: () => void }) {
  const t = useTranslations("atlasGit");
  const files = useMemo(() => commit.paths.map(fileOfCommit), [commit]);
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
      label={commit.subject}
      files={files}
      lines={lines}
      top={<CommitHeading commit={commit} onFile={(path) => paneRef.current?.focusHeading(path)} />}
      startAt={null}
      tickOf={() => null}
      wordsOf={wordsOf}
      onInView={() => {}}
      onEditor={() => {}}
      onEscape={onEscape}
    />
  );
}
