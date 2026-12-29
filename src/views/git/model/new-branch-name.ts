import type { LocalBranch } from "@/shared/contract/git-history";
import { compareText } from "@/shared/lib/locale-text/text-order";

/** As many beginnings as stand in one short list. */
const PREFIXES = 8;
/** What teams begin branches with, also where no branch of the repository does yet. */
const USUAL = ["feat/", "feature/", "fix/", "bugfix/", "hotfix/", "docs/", "chore/", "refactor/", "test/", "perf/", "release/"];
const BEGINNING = /^([^/\s]+\/)(.*)$/s;

/** What the repository's own branches begin with, such as `feat/`, the one with the newest commit first. */
export function prefixesOf(branches: readonly LocalBranch[]): string[] {
  const newest = [...branches].sort((a, b) => compareText(b.committedAt ?? "", a.committedAt ?? ""));
  return [...new Set(newest.flatMap(({ name }) => BEGINNING.exec(name)?.[1] ?? []))].slice(0, PREFIXES);
}

export interface TypedName {
  /** `""` for a name that begins with none. */
  prefix: string;
  rest: string;
  /** Chosen or typed by the person, so nothing typed after it takes its place. */
  isOwn?: boolean;
}

/**
 * What stands in the field after `typed`: a blank becomes a hyphen in sight. A beginning typed out takes the place
 * of the one that was offered where it is one of the repository's or a usual one. Any other is a part of the name,
 * and so is one after a beginning of the person's own, as in `team/fix/lane`.
 */
export function nameAsTyped(typed: string, before: TypedName, known: readonly string[]): TypedName {
  const cleaned = typed.trimStart().replace(/\s+/g, "-");
  const [, own, rest] = BEGINNING.exec(cleaned) ?? [];
  const isBeginning = own !== undefined && (before.prefix === "" || (before.isOwn !== true && (known.includes(own) || USUAL.includes(own))));
  return isBeginning ? { prefix: own, rest: rest ?? "", isOwn: true } : { ...before, rest: cleaned };
}

/** Hyphens at its end wait for the next word, so they are no part of the name. */
export const wholeName = ({ prefix, rest }: TypedName): string => {
  const ended = rest.replace(/-+$/, "");
  return ended === "" ? "" : `${prefix}${ended}`;
};
