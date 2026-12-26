import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { authoredWords } from "@/shared/lib/concept-display/authored-text";
import { AuthoredText } from "@/shared/ui/authored-text/authored-text";
import { InlineEditable, OntologyMapKindGlyph } from "@/shared/ui";
import { PAGE_TITLE } from "@/shared/ui/tokens/page-frame";

/**
 * The project's name and its description in up to three lines, with the actions on the right. The full description shows on hover; editing opens all of it.
 */
export function ProjectHeader({
  name,
  description,
  descriptionEditable,
  editable,
  onSaveName,
  onSaveDescription,
  isGone,
  onHoldsWords,
  readOnly,
  actions,
}: {
  name: string;
  description: string;
  descriptionEditable: boolean;
  editable: boolean;
  onSaveName: (next: string) => Promise<void>;
  onSaveDescription: (next: string) => Promise<void>;
  /** The project's document left the folder while words are held. */
  isGone: boolean;
  onHoldsWords: (holds: boolean) => void;
  /** The website's way to open a folder, drawn only when the page cannot edit. */
  readOnly: ReactNode;
  actions: ReactNode;
}) {
  const t = useTranslations("projectPages.detail");
  return (
    <header data-testid="project-detail-header" className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 @max-[40rem]/page:basis-full">
        <div className="flex min-w-0 items-center gap-2.5">
          <OntologyMapKindGlyph kind="project" size={20} className="shrink-0" />
          <InlineEditable
            as="h1"
            value={name}
            editable={editable}
            onSave={onSaveName}
            isGone={isGone}
            onHoldsWords={onHoldsWords}
            ariaLabel={t("inlineNameAria")}
            className={`min-w-0 truncate ${PAGE_TITLE}`}
          />
        </div>
        {description || descriptionEditable ? (
          <span title={authoredWords(description) || undefined} className="mt-1.5 block min-w-0 max-w-[var(--measure-prose)]">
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
              isGone={isGone}
              onHoldsWords={onHoldsWords}
              ariaLabel={t("inlineDescriptionAria")}
              placeholder={t("inlineDescriptionPlaceholder")}
              dataTestId="project-detail-description"
              className="text-body leading-body text-[color:var(--color-text-tertiary)]"
            />
          </span>
        ) : null}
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
