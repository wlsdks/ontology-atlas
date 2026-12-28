import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import type { Stash } from "@/shared/contract/git-history";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { Button } from "@/shared/ui";

import type { StashEnd } from "../../model/branch-acts";
import type { BranchActs } from "../../model/use-branch-acts";
import { useNamedFiles } from "../../model/use-refusal-words";
import { PlaceHead } from "../PlaceHead";
import { useStashTime } from "../use-place-facts";
import { GitsWords } from "../form/GitsWords";
import { AnswerPress } from "./AnswerPress";
import { KeptTexts } from "./KeptTexts";

/** A sentence names this many files and counts the rest. */
const FILES_NAMED = 3;
const mono = (words: ReactNode) => <span className="font-mono text-label">{words}</span>;

/** What became of the switch or the stash that made this one, one fact to a line, and only what is known. */
function useEndWords(): (ended: StashEnd, onBranch: string | null) => ReactNode[] {
  const t = useTranslations("atlasGit.act");
  const named = useNamedFiles(FILES_NAMED);
  const alsoInFolder = (left: readonly string[]) => (left.length === 0 ? [] : [t("alsoInFolder", { files: named(left) })]);
  return (ended, onBranch) => {
    switch (ended.kind) {
      case "made":
        return alsoInFolder(ended.left);
      case "not-switched": {
        const { because } = ended;
        const files = "files" in because ? because.files : "file" in because ? [because.file] : [];
        return [
          t("notSwitched"),
          ...(onBranch === null ? [] : [t.rich("stillOn", { branch: onBranch, b: mono })]),
          ...(because.kind === "not-known" ? [] : [t(`because.${because.kind}`, { files: files.length === 0 ? "none" : named(files) })]),
          ...alsoInFolder(ended.left),
          t("popNote"),
        ];
      }
      case "unclear": {
        if (ended.asked === null) return [t("unclearStash")];
        const now = ended.here?.branch ?? null;
        if (now === null) return [t("unclearEnd")];
        return now === ended.asked ? [t.rich("nowOn", { branch: now, b: mono }), t("unseen")] : [t.rich("stillOn", { branch: now, b: mono }), t("unclearEnd")];
      }
      case "not-merged":
        return [...alsoInFolder(ended.left), t("popNote")];
      case "not-returned":
      case "put-back":
        return [t("popNote")];
    }
  };
}

/** The head over a stash's files: Pop, Delete with its question, and *Put back* for one that was deleted. */
export function StashHead({ stash, files, onBranch, acts, onSeeChanges }: {
  /** `null` until the names are read. */
  stash: Stash | null;
  /** `null` until its files are read: nothing is said of them before. */
  files: number | null;
  /** The checked-out branch, as read after the act. */
  onBranch: string | null;
  acts: BranchActs;
  onSeeChanges: () => void;
}) {
  const t = useTranslations("atlasGit.act");
  const timeOf = useStashTime();
  const endWords = useEndWords();
  const [isAsking, setAsking] = useState(false);
  const intent = useFocusIntent();
  const cancel = useRef<HTMLButtonElement>(null);
  const ask = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isAsking) cancel.current?.focus({ preventScroll: true });
  }, [isAsking]);
  if (stash === null) return <PlaceHead kind="stash" name={t("stash")} under={<> </>} facts={undefined} kept={1} />;

  const dropped = acts.dropped.find((each) => each.stash.hash === stash.hash) ?? null;
  const count = files ?? dropped?.files ?? null;
  const time = timeOf(stash);
  /** A name a person gave it, beside the branch it was made on. */
  const ownName = stash.isNamed && stash.message !== stash.branch ? stash.message : null;
  const from = stash.branch === null ? null : t.rich("stashFrom", { branch: stash.branch, b: mono });
  const frame = {
    kind: "stash" as const,
    name: count === null ? t("stash") : t("stashedFiles", { count }),
    beside: time === null ? null : <span className="shrink-0 text-label font-normal text-[color:var(--color-text-tertiary)]">{time}</span>,
    under: ownName === null ? (from ?? <> </>) : <span title={ownName}>{from}{from === null ? null : " · "}{ownName}</span>,
  };
  if (dropped !== null) {
    return (
      <PlaceHead
        {...frame}
        facts={t("dropped")}
        answer={dropped}
        note={t("dropAskNote")}
        kept={1}
        press={<AnswerPress busy={acts.running === "putBack"} onClick={() => void acts.putBack(dropped)}>{t("putBack")}</AnswerPress>}
      />
    );
  }
  if (isAsking) {
    const onCancel = () => {
      setAsking(false);
      intent.focus(ask, { preventScroll: true });
    };
    return (
      <PlaceHead
        {...frame}
        facts={t("dropAsk", { count: files ?? 0 })}
        note={t("dropAskNote")}
        kept={1}
        press={
          <span
            className="flex gap-2"
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.stopPropagation();
              onCancel();
            }}
          >
            <Button ref={cancel} size="sm" variant="ghost" onClick={onCancel}>{t("cancel")}</Button>
            <Button size="sm" variant="outline" data-testid="git-drop-yes" busy={acts.running === "drop"} onClick={() => { setAsking(false); void acts.drop(stash, files); }}>{t("dropYes")}</Button>
          </span>
        }
      />
    );
  }
  const said = acts.said?.kind === "stashed" && acts.said.stash === stash.hash ? acts.said : null;
  const ended = said?.ended ?? null;
  const isHalfDone = ended?.kind === "not-switched" || ended?.kind === "unclear";
  const facts = isHalfDone
    ? files === null ? undefined : t("allHere", { count: files })
    : ended?.kind === "not-merged" ? t("merged.onlyStashed") : ended?.kind === "not-returned" ? t("notReturned") : ended?.kind === "put-back" ? t("putBackDone") : t("popNote");
  const lines = [...(ended === null ? [] : endWords(ended, onBranch)), ...(acts.waits ? [t(`waits.${acts.waits}`)] : [])];
  return (
    <PlaceHead
      {...frame}
      facts={facts}
      answer={said}
      note={lines.length === 0 ? null : (
        <>
          {lines.map((words, at) => <p key={at}>{words}</p>)}
          {ended?.kind !== "not-merged" ? null : (
            <>
              {ended.kept.length === 0 ? null : <><p className="mt-2">{t("merged.stashedKept")}</p><KeptTexts texts={ended.kept} testId="git-merge-kept" /></>}
              <GitsWords lines={ended.said} />
            </>
          )}
        </>
      )}
      kept={1}
      press={
        <span className="flex gap-2">
          {ended?.kind === "unclear" ? (
            <Button size="sm" variant="ghost" data-testid="git-see-changes" onClick={onSeeChanges}>{t("seeChanges")}</Button>
          ) : isHalfDone ? null : (
            <Button ref={ask} size="sm" variant="ghost" data-testid="git-drop" onClick={() => setAsking(true)}>{t("drop")}</Button>
          )}
          <Button size="sm" variant={ended?.kind === "unclear" ? "outline" : "primary"} data-testid="git-pop" waiting={acts.waits !== null} busy={acts.running === "pop"} onClick={() => void acts.pop(stash, files)}>{t("pop")}</Button>
        </span>
      }
    />
  );
}
