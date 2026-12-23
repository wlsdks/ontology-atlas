import { useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { Button } from "@/shared/ui";
import { AuthoredText } from "@/shared/ui/authored-text/authored-text";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { Link } from "@/shared/ui/routing/link";

import { panelActionClass } from "./PanelFooter";

const DEFINITION_TEXT =
  "text-body leading-body break-words [overflow-wrap:anywhere] text-[color:var(--map-panel-text-secondary)]";

/**
 * The definition sentence as written, with no label: six lines, and a press opens the rest in
 * place. Only a sentence that is actually cut is pressable. A concept without one says so, quietly.
 */
export function MeaningZone({ definition, undocumented, unreadable, onWrite }: {
  definition: string | null;
  undocumented: boolean;
  /** The document that is there but does not read as a concept. */
  unreadable: { address: AppAddress; label: string } | null;
  onWrite?: () => void;
}) {
  const tEdit = useTranslations("conceptPanel.edit");
  const t = useTranslations("docsVault.frontmatterBlock.validatorIssues");
  const zoneRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);

  useEffect(() => {
    const zone = zoneRef.current;
    if (!zone || open || typeof ResizeObserver === "undefined") return;
    // The zone is watched, not the text: the text is remounted when its wrapper becomes a button,
    // and a detached element measures 0, which would read as "not cut".
    const observer = new ResizeObserver(() => {
      const text = textRef.current;
      if (text) setCut(text.scrollHeight > text.clientHeight + 1);
    });
    observer.observe(zone);
    return () => observer.disconnect();
  }, [definition, open]);

  if (!definition) {
    return (
      <div className="px-[var(--map-panel-pad)] pb-3">
        <p
          data-testid="map-detail-panel-definition"
          data-definition="missing"
          className="text-body leading-body text-[color:var(--map-panel-text-quaternary)]"
        >
          {unreadable ? tEdit("unreadable") : undocumented ? tEdit("undocumented") : t("definitionMissing")}
        </p>
        {unreadable ? (
          <Link {...unreadable.address} data-testid="map-detail-panel-open-unreadable" className={`${panelActionClass(true)} mt-2`}>
            {unreadable.label}
          </Link>
        ) : onWrite ? (
          <Button size="sm" className="mt-2" data-testid="map-detail-panel-write-document" onClick={onWrite}>
            {tEdit("writeDocument")}
          </Button>
        ) : null}
      </div>
    );
  }

  const pressable = open || cut;
  const text = (
    <span ref={textRef} className={`${open ? "block" : "line-clamp-6"} ${DEFINITION_TEXT}`}>
      <AuthoredText text={definition} codeClassName="font-mono text-label" />
    </span>
  );
  const state = open ? "open" : cut ? "cut" : "whole";
  return (
    <div ref={zoneRef} className="px-[var(--map-panel-pad)] pb-3">
      {pressable ? (
        <button
          type="button"
          data-testid="map-detail-panel-definition"
          data-definition={state}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="-mx-1.5 block w-[calc(100%+0.75rem)] rounded-chip px-1.5 py-0.5 text-left hover:bg-[color:var(--map-panel-row-hover)] focus-visible:bg-[color:var(--map-panel-row-hover)]"
        >
          {text}
        </button>
      ) : (
        <div data-testid="map-detail-panel-definition" data-definition={state} className="py-0.5">
          {text}
        </div>
      )}
    </div>
  );
}
