import { createPortal } from "react-dom";
import type { useTranslations } from "use-intl";

import type { LibraryIndexSegment } from "@/shared/lib/preferences/library-preferences";
import { SegmentedControl } from "@/shared/ui/fields/segmented-control";

interface LibraryPlaceSwitchProps {
  host: HTMLElement;
  place: LibraryIndexSegment;
  onChange: (place: LibraryIndexSegment) => void;
  t: ReturnType<typeof useTranslations<"library">>;
}

/**
 * The Wiki and Sources places in the header strip, drawn only while the index is folded: the index's
 * own rows lead between them otherwise, and a folded index leaves Sources no other door.
 */
export function LibraryPlaceSwitch({ host, place, onChange, t }: LibraryPlaceSwitchProps) {
  return createPortal(
    <>
      <span aria-hidden className="h-5 w-px bg-[color:var(--color-divider)]" />
      <SegmentedControl<LibraryIndexSegment>
        value={place}
        onChange={onChange}
        ariaLabel={t("workspace.title")}
        size="lg"
        testId="library-place-switch"
        options={[
          { value: "wiki", label: t("workspace.wiki"), testId: "library-place-wiki" },
          { value: "sources", label: t("workspace.sources"), testId: "library-place-sources" },
        ]}
      />
    </>,
    host,
  );
}
