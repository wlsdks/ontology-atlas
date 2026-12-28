import { ChevronDown, ChevronUp } from "lucide-react";
import { useTranslations } from "use-intl";

import { controlClass } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

/** The past commits' heading at the foot of the files: a press brings the commits up and takes them down again. */
export function PastCommitsHeading({ isUp, onPress }: { isUp: boolean; onPress: () => void }) {
  const t = useTranslations("atlasGit");
  const Chevron = isUp ? ChevronUp : ChevronDown;
  return (
    <h2 className="flex min-w-0">
      <button
        type="button"
        data-testid="git-commits-up"
        aria-label={isUp ? t("history.backToFiles") : undefined}
        onClick={onPress}
        className={controlClass({ shape: "link", size: "lg", className: "gap-2 text-body font-[var(--font-weight-emphasis)] whitespace-nowrap text-[color:var(--color-text-primary)]" })}
      >
        {t("history.title")}
        <Chevron aria-hidden size={ICON_SIZE.sm} className="text-[color:var(--color-text-tertiary)]" />
      </button>
    </h2>
  );
}
