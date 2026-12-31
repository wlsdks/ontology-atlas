import { useTranslations } from "use-intl";

import type { ConceptCodeLink } from "@/shared/lib/project-source/concept-code-link";
import { Button } from "@/shared/ui";

/** Whether there is a row to draw. */
export const isCodeLinkShown = (link: ConceptCodeLink) => link.isWanted && (link.folder === "ready" || link.folder === "uncompared");

/** Stands where the concept's code row does once a file is linked, at the same height. */
export function CodeLinkRow({ link }: { link: ConceptCodeLink }) {
  const t = useTranslations("codeReader.link");
  return (
    <div className="px-[var(--map-panel-pad)]">
      <Button
        size="xs"
        variant="outline"
        busy={link.isBusy}
        title={link.folder === "ready" ? t("why") : undefined}
        onClick={link.onPick}
        data-testid="map-detail-panel-code-link"
      >
        {t("pick")}
      </Button>
      {link.refusal ? (
        <p role="alert" className="mt-1 break-keep text-label leading-label text-[color:var(--color-danger-text)] [overflow-wrap:anywhere]">
          {link.refusal}
        </p>
      ) : null}
    </div>
  );
}
