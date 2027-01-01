import type { DeployedEnvironment } from "@/shared/contract/git-history";

import { markOf } from "../../lib/github/check-states";
import { useGithubAnswer } from "../../model/github/use-github";
import { useStateWord } from "./use-github-words";

const NOWHERE: readonly DeployedEnvironment[] = [];

/** Once GitHub was asked: what CI said of a commit, in a word, and where it was deployed. */
export function useCommitMarks(hash: string): { state: string | null; environments: readonly DeployedEnvironment[] } {
  const place = useGithubAnswer()?.place ?? null;
  const stateWord = useStateWord();
  const checks = place?.answer?.commits[hash];
  return {
    state: checks ? stateWord(checks.state, checks.githubWord) : null,
    environments: place?.deployments?.environments.filter((environment) => environment.hash === hash) ?? NOWHERE,
  };
}

/** The state that stands on the line in place of a commit's dot; `null` where no check answered. */
export function useStateOnLine() {
  const commits = useGithubAnswer()?.place?.answer?.commits;
  return (hash: string) => {
    const checks = commits?.[hash];
    const mark = checks ? markOf(checks.state) : "none";
    return mark === "none" ? null : mark;
  };
}
