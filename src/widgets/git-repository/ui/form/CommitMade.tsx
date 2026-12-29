import { Fragment } from "react";
import { useTranslations } from "use-intl";

import { FormSentence, SentencePress } from "@/features/commit-author";
import type { GitCommitAnswer } from "@/shared/lib/git/repository/commit";
import { failureCopy } from "@/shared/lib/failures/failure-code";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";

import { namesOf } from "../../lib/file-names";
import type { CommitStanding } from "../../model/commit-standing";
import type { PushStanding } from "../../model/next-commit";
import { GitsWords } from "./GitsWords";
import { FILES_NAMED } from "../use-file-names";
import { StillStaged } from "./StillStaged";

/** A commit that was made: what it holds, what else went in, and where its push stands. */
export function CommitMade({ made, push, endsMerge, isPushed, standing, needsPull, onOpen, onPush, onPull }: {
  made: Extract<GitCommitAnswer, { state: "committed" }>;
  push: PushStanding;
  /** It is the commit of *Finish merge*. */
  endsMerge: boolean;
  /** The remote has it by now, by whichever press. */
  isPushed: boolean;
  /** Only a commit that stands here can be sent from here. */
  standing: CommitStanding;
  /** The remote went on without this commit: nothing can be pushed before a pull. */
  needsPull: boolean;
  onOpen: () => void;
  onPush: () => void;
  onPull: () => void;
}) {
  const t = useTranslations("atlasGit");
  const lookup = useFailureLookup();
  const others = made.alsoHeld.map((file) => file.path);
  const { names, more } = namesOf(others, FILES_NAMED);
  const pushPress = <SentencePress onClick={onPush}>{t("remotePush")}</SentencePress>;
  const failed = failureCopy(push.state === "failed" ? push.why : null, t("pushFailed"), lookup, "other-program");
  // What else went in is counted among the files, so then they are named.
  const isPlainMerge = endsMerge && others.length === 0;
  const done = made.stopped ? t("commit.stoppedAfter") : isPlainMerge ? t("merge.finished") : t(isPushed ? "commit.donePushed" : "commit.done", { count: made.files });
  const waitsForPush = !isPushed && push.state === "held" && standing === "here";
  const hasFailed = !isPushed && push.state === "failed";
  /** The pull it was refused for is done, so only the push is left. */
  const isPulled = hasFailed && standing === "here" && failed.code === "push-non-fast-forward" && !needsPull;
  const openPress = others.length > 0 || made.stopped ? null : <SentencePress onClick={onOpen}>{t("commit.view")}</SentencePress>;
  const pushesHere = isPulled || (made.stopped && waitsForPush && others.length === 0);
  return (
    <div data-testid="git-commit-made" className="flex flex-col gap-2">
      <FormSentence
        press={
          openPress && pushesHere ? (
            <>
              <span className="mr-3">{openPress}</span> {pushPress}
            </>
          ) : pushesHere ? pushPress : openPress
        }
      >
        {done}
      </FormSentence>
      {others.length > 0 ? (
        <div className="-mt-1">
          <FormSentence ink="warning" title={others.join("\n")} press={<SentencePress onClick={onOpen}>{t("commit.seeLines")}</SentencePress>}>
            {t.rich("commit.alsoHeld", {
              count: others.length,
              names: () => (
                <>
                  {names.map((name, index) => (
                    <Fragment key={name}>
                      {/* A name breaks only where the column is narrower than it. */}
                      <span className="inline-block max-w-full">{index < names.length - 1 ? `${name},` : name}</span>{" "}
                    </Fragment>
                  ))}
                  {more > 0 ? t("moreSlugs", { count: more }) : null}
                </>
              ),
            })}
          </FormSentence>
        </div>
      ) : null}
      {waitsForPush && others.length > 0 ? (
        <div className="mt-1">
          <FormSentence press={pushPress}>{t("commit.pushHeld")}</FormSentence>
        </div>
      ) : null}
      {hasFailed && standing === "otherBranch" ? <FormSentence ink="warning">{t("pushFailed")}</FormSentence> : null}
      {hasFailed && standing === "here" && !isPulled ? (
        <div>
          <FormSentence ink="warning" press={needsPull ? <SentencePress onClick={onPull}>{t("track.pullLabel")}</SentencePress> : pushPress}>
            {failed.sentence}
          </FormSentence>
          {(failed.code === null || failed.code === "push-refused-by-remote") && failed.detail ? <GitsWords lines={[failed.detail]} /> : null}
        </div>
      ) : null}
      <StillStaged paths={made.stillStaged} />
    </div>
  );
}
