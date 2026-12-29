import type { LocalBranch } from "@/shared/contract/git-history";
import { compareText } from "@/shared/lib/locale-text/text-order";

/** As many beginnings as stand in one short list. */
const PREFIXES = 8;
const BEGINNING = /^([^/\s]+\/)(.*)$/s;

/** What the repository's own branches begin with, such as `feat/`, the one used last first. */
export function prefixesOf(branches: readonly LocalBranch[]): string[] {
  const newest = [...branches].sort((a, b) => compareText(b.committedAt ?? "", a.committedAt ?? ""));
  return [...new Set(newest.flatMap(({ name }) => BEGINNING.exec(name)?.[1] ?? []))].slice(0, PREFIXES);
}

export interface TypedName {
  /** `""` for a name that begins with none. */
  prefix: string;
  rest: string;
}

/** What stands in the field after `typed`: a blank becomes a hyphen in sight, and a beginning typed out takes the place of the one before the field. */
export function nameAsTyped(typed: string, prefix: string): TypedName {
  const cleaned = typed.trimStart().replace(/\s+/g, "-");
  const [, own, rest] = BEGINNING.exec(cleaned) ?? [];
  return own === undefined ? { prefix, rest: cleaned } : { prefix: own, rest: rest ?? "" };
}

/** Hyphens at its end wait for the next word, so they are no part of the name. */
export const wholeName = ({ prefix, rest }: TypedName): string => {
  const ended = rest.replace(/-+$/, "");
  return ended === "" ? "" : `${prefix}${ended}`;
};
