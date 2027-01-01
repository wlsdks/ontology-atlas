import type { DeployedEnvironment, GitPastCommit } from "@/shared/contract/git-history";

import { readSubject } from "./read-subject";

/** A name that stands on a commit, before what the commit says. */
export type RowName = { text: string } & ({ as: "remote" } | { as: "tag" } | { as: "environment"; environment: DeployedEnvironment });

/** So many names a row says; the others are a number after them. */
const NAMES_AT_A_LOOK = 3;

const holds = (text: string, found: string) => text.toLowerCase().includes(found.toLowerCase());

/** The names on a commit: where the remote stands, its tags, and where it was deployed. One that a search found leads, so that it is among those that are seen. */
export function namesOfRow({ tags }: Pick<GitPastCommit, "tags">, { upstream, environments, found }: { upstream: string | null; environments: readonly DeployedEnvironment[]; found: string | null }): { shown: RowName[]; rest: RowName[] } {
  const names: RowName[] = [
    ...(upstream === null ? [] : [{ text: upstream, as: "remote" } as const]),
    ...tags.map((text) => ({ text, as: "tag" }) as const),
    ...environments.map((environment) => ({ text: environment.name, as: "environment", environment }) as const),
  ];
  const at = found === null ? -1 : names.findIndex(({ text }) => holds(text, found));
  const led = at > 0 ? [names[at]!, ...names.slice(0, at), ...names.slice(at + 1)] : names;
  return { shown: led.slice(0, NAMES_AT_A_LOOK), rest: led.slice(NAMES_AT_A_LOOK) };
}

/** What a search found of a commit that its sentence and its names do not say. */
export type FoundBeside =
  /** The author, who is not said where it is the person here. */
  | { as: "author"; text: string }
  | { as: "number"; text: string }
  /** The type or the scope, which a row beside an opened commit leaves out. */
  | { as: "kind"; text: string };

export function foundBeside(commit: GitPastCommit, found: string | null): FoundBeside | null {
  if (found === null) return null;
  const { kind, scope, title, pullRequest } = readSubject(commit);
  if (holds(title, found) || commit.tags.some((tag) => holds(tag, found))) return null;
  const about = [scope, kind].find((each) => each !== null && holds(each, found));
  if (about) return { as: "kind", text: about };
  if (holds(commit.author, found)) return { as: "author", text: commit.author };
  return pullRequest !== null && holds(`#${pullRequest}`, found) ? { as: "number", text: `#${pullRequest}` } : null;
}
