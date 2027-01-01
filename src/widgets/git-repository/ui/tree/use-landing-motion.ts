import { useCallback, useState, type RefObject } from "react";

import { MOTION } from "@/shared/motion/tokens";

import { COMMIT_HEIGHT } from "../../lib/list-items";
import type { LaneInk } from "../../lib/tree/inks";
import { TIMING, useFoldMotion, type Line } from "../side/use-fold-motion";

/** The hook that the merged branch hung on: where the new commit's mark stands, and how far that has to go. */
export interface LandedHook {
  middle: number;
  by: number;
  ink: LaneInk;
}

/**
 * After a merge the new commit takes its row on top and the branch that came in gives its own up, so nothing
 * under that one moves. The marks and turns beside the rows go with them, and a straight line with both its ends.
 */
export function useLandingMotion<L extends Line & { height: number }>(listRef: RefObject<HTMLElement | null>, drawn: readonly L[], landed: { key: string; isMerge: boolean; /** Of the branch that came in. */ ink: LaneInk } | null) {
  const [hook, setHook] = useState<LandedHook | null>(null);
  const onMoved = useCallback(
    (moves: ReadonlyMap<string, number>, lines: readonly L[]) => {
      const at = lines.findIndex(({ key }) => String(key) === landed?.key);
      const [line, under] = [lines[at], lines[at + 1]];
      const pushed = (under && moves.get(String(under.key))) ?? 0;
      // The mark of the new commit comes down ahead of the rows it pushes, from over the first one.
      const by = (from: number) => {
        const over = lines.findLast(({ top }) => top <= from) ?? lines[0];
        return over === line ? pushed : ((over && moves.get(String(over.key))) ?? 0);
      };
      for (const part of listRef.current?.querySelectorAll<SVGElement>("[data-from]") ?? []) {
        const [from, to] = [Number(part.dataset.from), Number(part.dataset.to ?? part.dataset.from)];
        const isStraight = part.dataset.to !== undefined;
        const [first, last] = [by(from), by(isStraight ? to : from)];
        if (first === 0 && last === 0) continue;
        const scale = isStraight && to > from ? (to + last - from - first) / (to - from) : 1;
        part.animate?.([{ transform: `translate(0px, ${from + first - scale * from}px) scale(1, ${scale})` }, { transform: "translate(0px, 0px) scale(1, 1)" }], TIMING(MOTION.settle));
      }
      if (landed?.isMerge && line && under) setHook({ middle: line.top + COMMIT_HEIGHT / 2, by: pushed, ink: landed.ink });
    },
    [listRef, landed],
  );
  const leaving = useFoldMotion(listRef, drawn, landed === null ? 0 : 1, { slide: MOTION.settle, isNewLate: true, onMoved });
  return { leaving, hook, onHookGone: useCallback(() => setHook(null), []) };
}
