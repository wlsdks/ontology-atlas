import { diskFiguresOf } from './disk-row';
import { diskNow, useDiskRun } from './disk-run';

/** The GB left on the disk of `root` once it runs short; `null` before that, and until the disk is read. */
export function useLowDisk(root: string, isWatching: boolean): number | null {
  const disk = diskNow(useDiskRun(root, isWatching, 'space'));
  return disk?.isLow ? diskFiguresOf(disk).freeGb : null;
}
