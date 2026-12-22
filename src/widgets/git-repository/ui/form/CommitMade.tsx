import { useTranslations } from "use-intl";

import type { GitCommitAnswer } from "@/shared/lib/git/repository/commit";
import { failureCopy } from "@/shared/lib/failures/failure-code";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";

import { namesOf } from "../../lib/file-names";
import type { PushStanding } from "../../model/next-commit";
import { FormSentence, SentencePress } from "./FormSentence";
import { GitsWords } from "./GitsWords";
import { FILES_NAMED, StillStaged } from "./StillStaged";

/** A commit that was made: what it holds, what else went in, and where its push stands. */
export function CommitMade({ made, push, isPushed, onOpen, onPush }: {
  made: Extract<GitCommitAnswer, { state: "committed" }>;
  push: PushStanding;
  /** The remote has it by now, by whichever press. */
  isPushed: boolean;
  onOpen: () => void;
  onPush: () => void;
}) {
  const t = useTranslations("atlasGit");
  const lookup = useFailureLookup();
  const others = made.alsoHeld.map((file) => file.path);
  const { names, more } = namesOf(others, FILES_NAMED);
  const pushPress = <SentencePress onClick={onPush}>{t("remotePush")}</SentencePress>;
  const failed = failureCopy(push.state === "failed" ? push.why : null, t("pushFailed"), lookup, "other-program");
  const done = made.stopped ? t("commit.stoppedAfter") : t(isPushed ? "commit.donePushed" : "commit.done", { count: made.files });
  const waitsForPush = !isPushed && push.state === "held";
  return (
    <div data-testid="git-commit-made" className="flex flex-col gap-2">
      <FormSentence
        title={others.length > 0 ? others.join("\n") : undefined}
        press={
          others.length > 0 ? null : made.stopped ? (waitsForPush ? pushPress : null) : <SentencePress onClick={onOpen}>{t("commit.view")}</SentencePress>
        }
      >
        {done}
        {/* A full-width stop brings its own room. */}
        {others.length > 0 ? `${done.endsWith("。") ? "" : " "}${t("commit.alsoHeld", { count: others.length, names: more > 0 ? `${names} ${t("moreSlugs", { count: more })}` : names })}` : null}
      </FormSentence>
      {others.length > 0 ? (
        <div>
          <SentencePress onClick={onOpen}>{t("commit.seeLines")}</SentencePress>
        </div>
      ) : null}
      {waitsForPush && others.length > 0 ? <FormSentence press={pushPress}>{t("commit.pushHeld")}</FormSentence> : null}
      {!isPushed && push.state === "failed" ? (
        <div>
          <FormSentence ink="warning" press={pushPress}>
            {failed.sentence}
          </FormSentence>
          {failed.code === null && failed.detail ? <GitsWords lines={[failed.detail]} /> : null}
        </div>
      ) : null}
      <StillStaged paths={made.stillStaged} />
    </div>
  );
}
