import type { ReactNode } from "react";

import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { markOf } from "../../lib/github/check-states";
import { useGithubAnswer } from "../../model/github/use-github";
import { CheckGlyph } from "./CheckGlyph";
import { EnvironmentMark } from "./DeploymentFlags";
import { useStateWord } from "./use-github-words";

/** At the end of a commit's title in History: where it was deployed and what CI said, once GitHub was asked. */
export function CommitMarks({ hash }: { hash: string }): ReactNode {
  const place = useGithubAnswer()?.place ?? null;
  const stateWord = useStateWord();
  const checks = place?.answer?.commits[hash] ?? null;
  const environments = place?.deployments?.environments.filter((environment) => environment.hash === hash) ?? [];
  if (checks === null && environments.length === 0) return null;
  const word = checks === null ? "" : stateWord(checks.state, checks.githubWord);
  return (
    <span data-testid="git-commit-marks" className="flex max-w-2/5 min-w-0 shrink-0 items-center gap-2">
      {environments.map((environment) => <EnvironmentMark key={environment.id} environment={environment} className="h-4.5" />)}
      {checks === null ? null : <span title={word} className="flex shrink-0"><CheckGlyph state={markOf(checks.state)} size={ICON_SIZE.md} /><span className="sr-only">{word}</span></span>}
    </span>
  );
}
