import { isTauri } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import { readWorkarounds, type WorkaroundProgress, type WorkaroundReport, type WorkaroundWeek } from '@/shared/lib/workarounds';

/**
 * The count of one folder's repository as it arrives: `report` is null until the working tree is
 * counted, then grows a week at a time while `progress` holds the last step; `progress` is null once
 * every week is in. `failed` holds the code of a count that did not finish, with no report on screen.
 */
export interface WorkaroundsCount {
  report: WorkaroundReport | null;
  progress: WorkaroundProgress | null;
  failed: string | null;
  /** Counts again, keeping the last report on screen until the new working tree is counted. */
  recount: () => void;
}

interface Held {
  root: string;
  report: WorkaroundReport | null;
  progress: WorkaroundProgress | null;
  failed: string | null;
}

/**
 * The last finished count. A screen that is opened again shows it at once and counts behind it, and
 * draws again from the moment the working tree counts differently.
 */
let finished: Held | null = null;
const finishedOf = (root: string | null) => (finished?.root === root ? finished : null);

const isSameReport = (a: WorkaroundReport | null, b: WorkaroundReport) => JSON.stringify(a) === JSON.stringify(b);

/** The week arrives with its own place in the strip; the strip reads oldest first. */
export function withWeek(report: WorkaroundReport, week: WorkaroundWeek): WorkaroundReport {
  const weeks = [...report.weeks.filter((held) => held.weekStart !== week.weekStart), week].sort((a, b) =>
    a.weekStart < b.weekStart ? -1 : a.weekStart > b.weekStart ? 1 : 0,
  );
  return { ...report, weeks };
}

/**
 * The next report for one progress message: the working tree replaces the report, a week joins it.
 * A recount keeps the weeks already drawn until its own arrive, so the strip does not empty.
 */
export function applyProgress(report: WorkaroundReport | null, progress: WorkaroundProgress): WorkaroundReport | null {
  if (progress.kind === 'now') {
    return progress.report.weeks.length > 0 || !report ? progress.report : { ...progress.report, weeks: report.weeks };
  }
  return report ? withWeek(report, progress.week) : null;
}

const codeOf = (error: unknown): string =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : 'workarounds-failed';

/**
 * Counts the workarounds of the repository that holds `vaultRoot`, in the app only: the website
 * opens no folder. Nothing is written and nothing leaves the computer; Rust reads the files and
 * Git history (`src-tauri/crates/workarounds/src/count.rs`).
 */
export function useWorkaroundsReport(vaultRoot: string | null): WorkaroundsCount {
  const usable = vaultRoot !== null && isTauri();
  const [held, setHeld] = useState<Held | null>(null);
  const [round, setRound] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    if (!usable || vaultRoot === null) return undefined;
    const run = ++latest.current;
    const current = () => run === latest.current;
    let shown = finishedOf(vaultRoot)?.report ?? null;
    readWorkarounds(vaultRoot, (progress) => {
      if (!current()) return;
      if (shown && (progress.kind !== 'now' || isSameReport({ ...progress.report, weeks: shown.weeks }, shown))) return;
      shown = null;
      setHeld((was) => {
        const base = was?.root === vaultRoot ? was : finishedOf(vaultRoot) ?? { root: vaultRoot, report: null, progress: null, failed: null };
        return { ...base, report: applyProgress(base.report, progress), progress, failed: null };
      });
    }).then(
      (report) => {
        if (!current()) return;
        const isShown = shown !== null && isSameReport(shown, report);
        if (!isShown) finished = { root: vaultRoot, report, progress: null, failed: null };
        setHeld((was) => (isShown && was === null ? was : finished));
      },
      (error: unknown) => {
        if (!current()) return;
        finished = null;
        setHeld({ root: vaultRoot, report: null, progress: null, failed: codeOf(error) });
      },
    );
    return () => {
      latest.current += 1;
    };
  }, [usable, vaultRoot, round]);

  const recount = useCallback(() => setRound((value) => value + 1), []);
  const mine = !usable ? null : held?.root === vaultRoot ? held : finishedOf(vaultRoot);
  return { report: mine?.report ?? null, progress: mine?.progress ?? null, failed: mine?.failed ?? null, recount };
}
