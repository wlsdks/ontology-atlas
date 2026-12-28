import type { useTranslations } from "use-intl";
import { FilePlusCorner } from "lucide-react";

import { ActionFeedbackGlyph, type ActionFeedbackState } from "@/shared/motion/status-glyphs/ActionFeedbackGlyph";
import { Button } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

/** The act of a folder without a source. */
export function AddFilesButton({ onPress, busy, feedback, t }: {
  onPress: () => void;
  busy: boolean;
  feedback: ActionFeedbackState;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  return (
    <Button size="md" disabled={busy} aria-busy={feedback === "working" || undefined} onClick={onPress} data-testid="library-start-add-files">
      <ActionFeedbackGlyph state={feedback} icon={<FilePlusCorner size={ICON_SIZE.lg} aria-hidden />} size={ICON_SIZE.lg} />
      {t("sources.add")}
    </Button>
  );
}
