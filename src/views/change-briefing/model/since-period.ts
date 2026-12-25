import type { ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';
import { briefingRange, localDate, type BriefingRange } from './briefing-model';

/**
 * The days the list spans. It begins with the oldest change where one is dated before the look, as a
 * change merged elsewhere and fetched after it is; a look dated after today is a clock set back.
 */
export function sinceRange(at: number, changes: ChangeBriefing | null, today: string): BriefingRange | null {
  const days = (changes?.commits ?? []).map(({ committedAt }) => new Date(committedAt)).filter((day) => !Number.isNaN(day.getTime()));
  const first = [localDate(new Date(at)), today, ...days.map(localDate)].reduce((oldest, day) => (day < oldest ? day : oldest));
  const last = [today, ...days.map(localDate)].reduce((newest, day) => (day > newest ? day : newest));
  return briefingRange('custom', today, first, last);
}

/** Whether the open folder lies in the repository read, so the Git screen speaks of the same one. */
export function isRepositoryOf(sourceRoot: string, vaultPath: string | null): boolean {
  const slashed = (path: string) => path.replaceAll('\\', '/').replace(/\/+$/, '');
  if (!vaultPath || !sourceRoot) return false;
  const [folder, repository] = [slashed(vaultPath), slashed(sourceRoot)];
  return folder === repository || folder.startsWith(`${repository}/`);
}
