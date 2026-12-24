import type { BriefingCommit } from '@/shared/lib/git/tauri-change-briefing';

/**
 * The subjects Atlas writes on the commits it makes itself: a person's mark and its Undo
 * (`recheck-settle.ts`), an automation's recheck and its Undo (the Library's `recheck-pass.ts`).
 */
const ATLAS_SUBJECT = /^docs: (?:mark|undo still true on|recheck|undo the recheck of) \d+ concepts?(?: still true against the code| against the code)?$/;

/** Whether Atlas made this commit to record a check: nobody merged work with it. */
export function isAtlasCommit(commit: Pick<BriefingCommit, 'subject' | 'paths'>): boolean {
  return ATLAS_SUBJECT.test(commit.subject) && commit.paths.every((path) => path.endsWith('.md'));
}

/** The commits that are somebody's work, in the order given; `commits` itself when all are. */
export function mergedWork(commits: readonly BriefingCommit[]): readonly BriefingCommit[] {
  return commits.some(isAtlasCommit) ? commits.filter((commit) => !isAtlasCommit(commit)) : commits;
}
