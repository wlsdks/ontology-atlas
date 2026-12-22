import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { authoredWords } from "@/shared/lib/concept-display/authored-text";
import { AuthoredText } from "@/shared/ui/authored-text/authored-text";
import { InlineEditable, OntologyMapKindGlyph } from "@/shared/ui";
import { PAGE_TITLE } from "@/shared/ui/tokens/page-frame";

/**
 * The project's name, its description in up to three lines and when it last changed, with the
 * actions on the right. The full description shows on hover; editing opens all of it.
 */
export function ProjectHeader({
  name,
  description,
  descriptionEditable,
  updated,
  editable,
  onSaveName,
  onSaveDescription,
  readOnly,
  actions,
}: {
  name: string;
  description: string;
  descriptionEditable: boolean;
  /** `null` while Git is asked for the date. */
  updated: string | null;
  editable: boolean;
  onSaveName: (next: string) => Promise<void>;
  onSaveDescription: (next: string) => Promise<void>;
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
        <div className="mt-1.5 flex min-w-0 items-baseline gap-x-3 gap-y-1 @max-[50rem]/project-page:flex-wrap">
          {description || descriptionEditable ? (
            <span title={authoredWords(description) || undefined} className="min-w-0 max-w-[var(--measure-prose)] has-[textarea]:flex-1">
              <InlineEditable
                as="p"
                multiline
                value={description}
                view={
                  <span className="line-clamp-3">
                    <AuthoredText text={description} codeClassName="font-mono text-label" />
                  </span>
                }
                editable={descriptionEditable}
                onSave={onSaveDescription}
                ariaLabel={t("inlineDescriptionAria")}
                placeholder={t("inlineDescriptionPlaceholder")}
                dataTestId="project-detail-description"
                className="text-body leading-body text-[color:var(--color-text-tertiary)]"
              />
            </span>
          ) : null}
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
