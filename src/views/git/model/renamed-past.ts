import type { ListedRefs, PastDefault } from "@/shared/contract/git-history";

/** The commit each local branch stood at as the counts were asked for. */
export type Tips = Readonly<Record<string, string>>;

export const tipsOf = (refs: ListedRefs): Tips => Object.fromEntries(refs.branches.map(({ name, hash }) => [name, hash]));

/** What was counted of a branch holds under its new name until Git has counted again, as its commits are the same. */
export function pastUnderNewNames(past: PastDefault, tips: Tips, refs: ListedRefs): PastDefault {
  const { commits } = past;
  if (commits === null) return past;
  const names = new Set(refs.branches.map(({ name }) => name));
  const gone = Object.keys(tips).filter((name) => !names.has(name) && name in commits);
  const renamed = refs.branches.flatMap(({ name, hash }) => {
    const before = name in tips ? undefined : gone.find((each) => tips[each] === hash);
    return before === undefined ? [] : [{ name, before }];
  });
  if (renamed.length === 0) return past;
  return {
    ...past,
    commits: { ...commits, ...Object.fromEntries(renamed.map(({ name, before }) => [name, commits[before]!])) },
    likelyKept: [...past.likelyKept, ...renamed.filter(({ before }) => past.likelyKept.includes(before)).map(({ name }) => name)],
  };
}
