import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { InlineEditable, OntologyMapKindGlyph } from "@/shared/ui";
import { PAGE_TITLE } from "@/shared/ui/tokens/page-frame";

/**
 * The project in two lines: its name, then its one-line description and when it last changed, with
 * the actions on the right. The full description shows on hover; editing opens the whole field.
 */
export function ProjectHeader({
  name,
  tagline,
  updated,
  editable,
  onSaveName,
  onSaveTagline,
  readOnly,
  actions,
}: {
  name: string;
  tagline: string;
  updated: string;
  editable: boolean;
  onSaveName: (next: string) => Promise<void>;
  onSaveTagline: (next: string) => Promise<void>;
  /** The website's way to open a folder, drawn only when the page cannot edit. */
  readOnly: ReactNode;
  actions: ReactNode;
}) {
  const t = useTranslations("projectPages.detail");
  return (
    <header data-testid="project-detail-header" className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2.5">
          <OntologyMapKindGlyph kind="project" size={20} className="shrink-0" />
          <InlineEditable
            as="h1"
            value={name}
            editable={editable}
            onSave={onSaveName}
            ariaLabel={t("inlineNameAria")}
            className={`min-w-0 truncate ${PAGE_TITLE}`}
          />
        </div>
        <div className="mt-1.5 flex min-w-0 items-baseline gap-3">
          <span title={tagline || undefined} className="min-w-0 max-w-[var(--measure-prose)]">
            <InlineEditable
              as="p"
              value={tagline}
              editable={editable}
              onSave={onSaveTagline}
              ariaLabel={t("inlineDescriptionAria")}
              placeholder={t("inlineDescriptionPlaceholder")}
              dataTestId="project-detail-description"
              className="truncate text-body leading-body text-[color:var(--color-text-tertiary)]"
            />
          </span>
          <span data-testid="project-detail-updated" className="shrink-0 text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">
            {updated}
          </span>
        </div>
        {readOnly ? (
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <span data-testid="project-detail-readonly-badge" className="min-w-0 text-label leading-label text-[color:var(--color-text-tertiary)]">
              {t("readOnlyBadge")}
            </span>
            {readOnly}
          </div>
        ) : null}
      </div>
      {actions}
    </header>
  );
}
