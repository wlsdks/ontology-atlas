import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import { readSubject } from "./read-subject";

/** The one thing a commit's row says beside its title. */
export interface BesideTitle {
  text: string;
  /** Names a place in the history, a tag or the remote's branch, and not what the commit is about. */
  isMark: boolean;
}

/**
 * A search shows what it found where the title does not. Otherwise the rarest fact goes first: where the
 * remote stands, a tag, another person's name, and what of the project the commit touched.
 */
export function besideTitle(commit: GitPastCommit, { upstream, otherAuthor, found }: {
  upstream: string | null;
  otherAuthor: string | null;
  found: string | null;
}): BesideTitle | null {
  const { kind, scope, title, pullRequest } = readSubject(commit);
  const tag = commit.tags[0] ?? null;
  const holdsFound = (text: string | null) => found !== null && text !== null && text.toLowerCase().includes(found.toLowerCase());
  if (found !== null && !holdsFound(title)) {
    const foundTag = commit.tags.find(holdsFound);
    if (foundTag !== undefined) return { text: foundTag, isMark: true };
    const number = pullRequest === null ? null : `#${pullRequest}`;
    const text = [scope, commit.author, number, kind].find(holdsFound);
    if (text) return { text, isMark: false };
  }
  const mark = upstream ?? tag;
  if (mark !== null) return { text: mark, isMark: true };
  const text = otherAuthor ?? scope;
  return text === null ? null : { text, isMark: false };
}
