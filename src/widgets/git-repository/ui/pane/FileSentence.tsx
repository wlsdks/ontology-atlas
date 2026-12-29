import { useTranslations } from "use-intl";

import { FormSentence, SentencePress } from "@/features/commit-author";
import { gitErrorMessage } from "@/shared/lib/git/tauri-git";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";

import { nameOf } from "../../lib/file-names";
import type { FileSaid, NotDiscarded } from "../../model/file-acts";
import { StillStaged } from "../form/StillStaged";
import { CopyHeldText } from "../held/CopyHeldText";
import { NotBack } from "../stopped/NotBack";

export interface FileSentencePresses {
  onPutBack: (said: FileSaid) => void;
  onShowTrashed: (trashed: number) => void;
  onReadAgain: (path: string) => void;
  onShowInFolder: (path: string) => void;
}

/** What the last press on a file came to, and what can be done about it. */
export function FileSentence({ vaultPath, said, presses }: { vaultPath: string; said: FileSaid; presses: FileSentencePresses }) {
  const t = useTranslations("atlasGit");
  const lookup = useFailureLookup();
  const name = nameOf(said.path);
  switch (said.kind) {
    case "discarded":
      return <Discarded said={said} presses={presses} />;
    case "putBack":
      return <FormSentence>{t(said.unstaged ? "held.backUnstaged" : "held.back", { name })}</FormSentence>;
    case "failed":
      return <FormSentence ink="warning">{gitErrorMessage(said.error, lookup)}</FormSentence>;
    case "notPutBack":
      if (said.why.state === "gone") return <FormSentence ink="warning">{t("held.gone")}</FormSentence>;
      if (said.why.withheld) {
        // Pressed again once the newer file is moved away. A row of the held list has that press already.
        const again = said.from === null ? <SentencePress onClick={() => presses.onPutBack(said)}>{t("discard.putBack")}</SentencePress> : null;
        return <FormSentence ink="warning" press={again}>{t("held.changedSinceSecret", { name })}</FormSentence>;
      }
      return (
        <FormSentence ink="warning" press={said.why.canCopy ? <CopyHeldText vaultPath={vaultPath} putBack={said.putBack} /> : null}>
          {t("held.changedSince", { name })}
        </FormSentence>
      );
    case "sideTaken":
      return (
        <FormSentence press={<SentencePress data-focus="result" onClick={() => presses.onPutBack(said)}>{t("discard.putBack")}</SentencePress>}>
          {t("merge.sideReplaced")}
        </FormSentence>
      );
    case "notSettled":
      if (said.why.state === "notBack") return <NotBack came={said.why} isInPane />;
      if (said.why.state === "locked") return <FormSentence ink="warning" title={said.why.file}>{t("commit.locked")}</FormSentence>;
      return <FormSentence ink="warning">{t("merge.settleChanged", { name })}</FormSentence>;
    case "notDiscarded":
      return <Refused path={said.path} why={said.why} presses={presses} />;
  }
}

function Discarded({ said, presses }: { said: Extract<FileSaid, { kind: "discarded" }>; presses: FileSentencePresses }) {
  const t = useTranslations("atlasGit");
  const name = nameOf(said.path);
  const { done, question } = said;
  const { goes, instead } = question.asks;
  const wasDeleted = goes === "lastCommit" && question.change === "deleted";
  const words = () => {
    if (goes === "trash") return t("discard.toTrash", { name });
    if (goes === "both") return t("discard.doneRename", { name, oldName: nameOf(question.file.oldPath ?? "") });
    if (wasDeleted) return t("discard.doneDeleted", { name });
    if (instead === "trash") return t("discard.doneToTrash", { name });
    return done.putBack === null ? t("discardDone", { path: name }) : t("discard.done", { name });
  };
  const { trashed } = done;
  const press =
    done.putBack !== null ? (
      <SentencePress data-focus="result" onClick={() => presses.onPutBack(said)}>{t(wasDeleted ? "held.deleteAgain" : "discard.putBack")}</SentencePress>
    ) : trashed !== null ? (
      <SentencePress data-focus="result" onClick={() => presses.onShowTrashed(trashed)}>{t("discard.showTrash")}</SentencePress>
    ) : null;
  return (
    <div className="flex flex-col gap-2">
      <FormSentence ink="primary" title={said.path} press={press}>{words()}</FormSentence>
      <StillStaged paths={done.stillStaged} />
    </div>
  );
}

function Refused({ path, why, presses }: { path: string; why: NotDiscarded; presses: FileSentencePresses }) {
  const t = useTranslations("atlasGit");
  const name = nameOf(path);
  switch (why.state) {
    case "changed":
      return (
        <FormSentence ink="warning" press={<SentencePress onClick={() => presses.onReadAgain(path)}>{t("files.again")}</SentencePress>}>
          {t("discard.changedSince", { name })}
        </FormSentence>
      );
    case "locked":
      return <FormSentence ink="warning" title={why.file}>{t("commit.locked")}</FormSentence>;
    case "trashFailed":
      return (
        <div className="flex flex-col gap-1">
          <FormSentence ink="warning">{t("discard.trashFailed", { name })}</FormSentence>
          <FormSentence>{why.reason}</FormSentence>
        </div>
      );
    case "unsupported":
      return (
        <FormSentence ink="warning" press={<SentencePress onClick={() => presses.onShowInFolder(path)}>{t("discard.showFolder")}</SentencePress>}>
          {t("discard.unsupported")}
        </FormSentence>
      );
    case "refused": {
      const reason = why.why === "stagedApart" || why.why === "nameTaken" || why.why === "operation" ? why.why : "notHere";
      return <FormSentence ink="warning">{t(`discard.${reason}`, { name })}</FormSentence>;
    }
  }
}
