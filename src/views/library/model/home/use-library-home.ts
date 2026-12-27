import { useCallback, useEffect, type Dispatch, type SetStateAction } from "react";
import { writeLibraryGuideSeen } from "@/shared/lib/preferences/library-preferences";
import { RIGHT_DOCK_WIDTH_VAR } from "@/shared/lib/overlays/right-dock-reserve";
import { useChatWidth } from "@/widgets/agent-talk-panel";
import type { LibrarySelection, LibraryHomeSurface } from "../library-selection";
import type { useLibraryWorkActivity } from "../turns/use-library-work-activity";

/**
 * The guide opens only from its door. Raised by itself it covered the home's one primary press at
 * the moment a first copy made that press worth taking.
 */
export function useLibraryHome({
  selected, setHomeSurface, chatWidth, dockOpen, workActivity,
}: {
  selected: LibrarySelection;
  setHomeSurface: Dispatch<SetStateAction<LibraryHomeSurface>>;
  chatWidth: ReturnType<typeof useChatWidth>;
  dockOpen: boolean;
  workActivity: ReturnType<typeof useLibraryWorkActivity>;
}) {
  const { localReviewVisible } = workActivity;
  const homeVisible = selected === null && !localReviewVisible;
  const closeGuide = useCallback(() => {
    writeLibraryGuideSeen(true);
    setHomeSurface(null);
  }, [setHomeSurface]);

  useEffect(() => {
    const root = document.documentElement;
    if (!dockOpen) {
      root.style.removeProperty(RIGHT_DOCK_WIDTH_VAR);
      return undefined;
    }
    root.style.setProperty(RIGHT_DOCK_WIDTH_VAR, `${Math.round(chatWidth.width)}px`);
    return () => {
      root.style.removeProperty(RIGHT_DOCK_WIDTH_VAR);
    };
  }, [chatWidth.width, dockOpen]);

  return { homeVisible, closeGuide };
}
