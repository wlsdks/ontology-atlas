import { useLayoutEffect, useRef, type Ref, type RefObject } from "react";
import { useTranslations } from "use-intl";

import type { GithubLine } from "@/shared/contract/git-history";

import type { Reach } from "../../lib/github/reaches";
import type { LaneInk } from "../../lib/tree/inks";
import { usePastCommits } from "../../model/use-past-commits";
import type { ListHandle } from "../files/use-file-rows";
import { ListNotice } from "../files/ListNotice";
import { CommitList } from "../history/CommitList";
import { useWidth } from "../use-width";
import { SECTION_HEADING } from "./section-heading";

/** So much of the list in view shows that the press did something. */
const SEEN_AT_LEAST = 140;
const NOTHING = () => {};

/** The commits of the line that an environment lacks, in the rows of History. Git on this computer names them; GitHub is asked nothing. */
export function NotDeployed({ id, ref, vaultPath, line, ink, reach, ownName, opened, isPressed, scrollRef, onOpen }: {
  id: string;
  ref: Ref<Pick<ListHandle, "focus">>;
  vaultPath: string;
  line: GithubLine;
  ink: LaneInk;
  reach: Reach & { behind: number };
  ownName: string | null;
  opened: string | null;
  /** A person asked for it, so it comes into view. */
  isPressed: boolean;
  scrollRef: RefObject<HTMLElement | null>;
  onOpen: (hash: string) => void;
}) {
  const t = useTranslations("atlasGit");
  const room = useWidth(scrollRef);
  const { plain, failed, readMore, retry } = usePastCommits(vaultPath, { id: `line:${line.branch}`, head: line.commits[0]?.hash }, "", 0, true, NOTHING);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const [heading, scroller] = [headingRef.current, scrollRef.current];
    if (!isPressed || !heading || !scroller) return;
    if (heading.getBoundingClientRect().top > scroller.getBoundingClientRect().bottom - SEEN_AT_LEAST) heading.scrollIntoView({ block: "center" });
  }, [isPressed, reach.key, scrollRef]);
  const reachedAt = plain?.commits.findIndex(({ hash }) => hash === reach.hash) ?? -1;
  const lacking = plain === null ? [] : plain.commits.slice(0, reachedAt === -1 ? reach.behind : reachedAt);
  return (
    <section id={id} data-testid="git-github-not-deployed" aria-labelledby={`${id}-title`}>
      <h3 ref={headingRef} id={`${id}-title`} className={SECTION_HEADING}>{t("github.deploy.lacksHead", { environment: reach.names[0]!, count: reach.behind })}</h3>
      {failed ? <ListNotice live onAgain={retry}>{t("stale.commits")}</ListNotice> : null}
      {plain === null || lacking.length === 0 ? null : (
        <CommitList
          key={reach.key}
          ref={ref}
          vaultPath={vaultPath}
          fork={null}
          upstream={null}
          past={{ ...plain, commits: lacking, more: plain.more && lacking.length < reach.behind && reachedAt === -1 }}
          line={ink}
          ownName={ownName}
          opened={opened}
          room={room}
          scrollRef={scrollRef}
          returnTo={null}
          onReturned={NOTHING}
          onOpen={onOpen}
          onNearEnd={readMore}
        />
      )}
    </section>
  );
}
