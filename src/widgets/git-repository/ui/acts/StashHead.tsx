import { useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import type { Stash } from "@/shared/contract/git-history";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { Button } from "@/shared/ui";

import type { BranchActs } from "../../model/use-branch-acts";
import { PlaceHead } from "../PlaceHead";
import { useStashFacts } from "../use-place-facts";
import { AnswerPress } from "./AnswerPress";

const FILES_NAMED = 3;

/** The head over a stash's files: Pop, Delete with its question, and *Put back* for one that was deleted. */
export function StashHead({ stash, files, acts }: {
  /** `null` until the names are read. */
  stash: Stash | null;
  /** `null` until its files are read. */
  files: number | null;
  acts: BranchActs;
}) {
  const t = useTranslations("atlasGit.act");
  const factsOf = useStashFacts();
  const [isAsking, setAsking] = useState(false);
  const intent = useFocusIntent();
  const cancel = useRef<HTMLButtonElement>(null);
  const ask = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isAsking) cancel.current?.focus({ preventScroll: true });
  }, [isAsking]);
  const dropped = stash === null ? null : (acts.dropped.find((each) => each.stash.hash === stash.hash) ?? null);
  if (stash === null) return <PlaceHead kind="stash" name="" facts={undefined} />;
  if (dropped !== null) {
    return (
      <PlaceHead
        kind="stash"
        name={stash.message}
        facts={t("dropped")}
        note={t("droppedNote", { count: dropped.files })}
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
        kind="stash"
        name={stash.message}
        facts={t("dropAsk", { count: files ?? 0 })}
        note={t("dropAskNote")}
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
  return (
    <PlaceHead
      kind="stash"
      name={stash.message}
      facts={said ? t(`stashEnd.${said.ended.kind}`, { count: said.files }) : factsOf(stash)}
      isAnswer={said !== null}
      note={
        acts.waits
          ? t(`waits.${acts.waits}`)
          : said?.ended.kind === "not-switched" && said.ended.changed.length > 0
            ? t("changedMeanwhile", { name: said.ended.changed.slice(0, FILES_NAMED).join(", "), more: Math.max(0, said.ended.changed.length - FILES_NAMED) })
            : t("popNote")
      }
      press={
        <span className="flex gap-2">
          <Button ref={ask} size="sm" variant="ghost" data-testid="git-drop" onClick={() => setAsking(true)}>{t("drop")}</Button>
          <Button size="sm" data-testid="git-pop" waiting={acts.waits !== null} busy={acts.running === "pop"} onClick={() => void acts.pop(stash, files)}>{t("pop")}</Button>
        </span>
      }
    />
  );
}
