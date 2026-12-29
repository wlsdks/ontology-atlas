import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import { readSubject } from "./read-subject";

/** The one thing a commit's row says beside its title. */
export interface BesideTitle {
  text: string;
  /** A tag wears its own form; the remote's branch is a name too, and other words say what the commit is about. */
  as: "tag" | "remote" | "words";
  /** Tags on the same commit that are not said. */
  more?: number;
}

/**
 * A search shows what it found where the title does not. Otherwise the rarest fact goes first: where the
 * remote stands, a tag, another person's name. What of the project it touched stands on the opened commit.
 */
export function besideTitle(commit: GitPastCommit, { upstream, otherAuthor, found }: {
  upstream: string | null;
  otherAuthor: string | null;
  found: string | null;
}): BesideTitle | null {
  const { kind, scope, title, pullRequest } = readSubject(commit);
  const others = commit.tags.length - 1;
  const tagged = (text: string): BesideTitle => ({ text, as: "tag", ...(others > 0 ? { more: others } : {}) });
  const holdsFound = (text: string | null) => found !== null && text !== null && text.toLowerCase().includes(found.toLowerCase());
  if (found !== null && !holdsFound(title)) {
    const foundTag = commit.tags.find(holdsFound);
    if (foundTag !== undefined) return tagged(foundTag);
    const number = pullRequest === null ? null : `#${pullRequest}`;
    const text = [scope, commit.author, number, kind].find(holdsFound);
    if (text) return { text, as: "words" };
  }
  if (upstream !== null) return { text: upstream, as: "remote" };
  if (commit.tags[0] !== undefined) return tagged(commit.tags[0]);
  return otherAuthor === null ? null : { text: otherAuthor, as: "words" };
}
