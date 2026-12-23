import { type ReactNode, type RefObject } from "react";
import { BookOpen, HelpCircle } from "lucide-react";

import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { LibraryHomeStripDoor } from "../../model/home/library-home-doors";
import { HeaderDoor } from "./HeaderDoor";

const DOOR_ICON = {
  guide: HelpCircle,
  questions: BookOpen,
} as const;

/**
 * How to use, Questions and Conversation (and the updated answer's review while one waits) at the
 * title bar's end. Each stays in place while its surface is open, and a second press closes it.
 */
export function LibraryHomeStrip({ doors, conversation, review, workLine, guideAnchorRef, questionsAnchorRef }: {
  /** How to use and Questions; their popovers hang from these doors. */
  doors: readonly LibraryHomeStripDoor[];
  /** The conversation door, which carries a running turn's phase; null where no agent can talk. */
  conversation: ReactNode;
  /** The updated answer's review, while a proposal waits. */
  review: ReactNode;
  /** What last happened to this folder's files, while a page is open. */
  workLine: ReactNode;
  /**
   * The controls a popup hangs from, so it can read their rect and hand focus back. One prop per
   * anchor: a ref reached through a descriptor reads to `react-hooks/refs` as a value touched in render.
   */
  guideAnchorRef: RefObject<HTMLButtonElement | null>;
  questionsAnchorRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <span data-testid="library-doors" className="flex min-w-0 items-center gap-2">
      {workLine}
      {/* First, so the doors that are always there keep their place when it comes and goes. */}
      {review}
      {doors.map((door) => {
        const Icon = DOOR_ICON[door.id];
        return (
          <HeaderDoor
            key={door.id}
            ref={door.id === "guide" ? guideAnchorRef : questionsAnchorRef}
            onClick={door.onPress}
            data-testid={door.testId}
            data-library-door={door.id}
            aria-expanded={door.open}
            title={door.tooltip}
            icon={<Icon aria-hidden size={ICON_SIZE.sm} className="flex-none" />}
          >
            {door.label}
          </HeaderDoor>
        );
      })}
      {conversation}
    </span>
  );
}
