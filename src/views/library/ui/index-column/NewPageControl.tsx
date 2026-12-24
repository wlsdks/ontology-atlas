import { useState } from "react";
import type { useTranslations } from "use-intl";
import { Plus } from "lucide-react";

import type { LibraryWikiPage } from "@/entities/docs-vault";
import { humanPageSlug } from "@/features/library";
import { cn } from "@/shared/lib/cn";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { WIKI_SECTION_MESSAGE_KEYS, WIKI_SECTION_ORDER } from "@/shared/lib/library/wiki-page-schema";
import { Button, Dialog, IconButton } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { Input } from "@/shared/ui/fields/input";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { existingPageFor } from "../../model/reader/existing-page";

/**
 * The "+" in the tool row and the centred dialog that starts a page a person writes, from a title. A
 * title left half-written waits for the next opening, as the map's Add concept form keeps its own.
 */
export function NewPageControl({
  onNewPage,
  pages,
  onOpenPage,
  busy,
  vaultScope,
  t,
}: {
  /** Resolves false when the page was not created, which keeps the dialog open. */
  onNewPage: (title: string) => void | Promise<boolean>;
  /** The pages already here, so a title that names one says so before the press. */
  pages: readonly Pick<LibraryWikiPage, "slug" | "title">[];
  onOpenPage: (slug: string) => void;
  busy: boolean;
  vaultScope: string;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useArrivalMemory(`${vaultScope}:library-new-page`, "", (typed) => typed.trim() !== "");
  const [creating, setCreating] = useState(false);
  const close = () => setOpen(false);
  const finish = () => {
    close();
    setTitle("");
  };
  const existing = open ? existingPageFor(title, pages) : null;
  const opens = existing?.by === "file";
  const openExisting = (slug: string) => {
    finish();
    onOpenPage(slug);
  };
  const create = async () => {
    const trimmed = title.trim();
    if (!trimmed || busy || creating) return;
    if (existing?.by === "file") {
      openExisting(existing.slug);
      return;
    }
    setCreating(true);
    try {
      const created = await onNewPage(trimmed);
      if (created !== false) finish();
    } finally {
      setCreating(false);
    }
  };
  const isUntitled = title.trim() === "";
  const previewPath = (opens ? existing.slug : humanPageSlug(title.trim())) + ".md";

  return (
    <>
      <IconButton
        data-testid="library-new-page"
        label={t("wiki.newPage")}
        onClick={() => setOpen(true)}
        disabled={busy}
        aria-expanded={open}
        aria-haspopup="dialog"
        size="lg"
        tone="muted"
        hoverInk="strong"
        hoverSurface="lift"
        className="border border-[color:var(--color-border-soft)]"
      >
        <Plus size={ICON_SIZE.sm} aria-hidden />
      </IconButton>
      <Dialog
        open={open}
        onClose={close}
        labelledBy="library-new-page-title-heading"
        testId="library-new-page-row"
        size="md"
        className="max-h-[calc(100vh-var(--chrome-inset)*2)] overflow-y-auto flex flex-col gap-4"
      >
        <h2
          id="library-new-page-title-heading"
          className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
        >
          {t("wiki.newPageDialogTitle")}
        </h2>
        <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">
          {t("wiki.newPageDialogBody")}
        </p>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <Input
            data-testid="library-new-page-title"
            size="md"
            label={t("wiki.newPageTitle")}
            placeholder={t("wiki.newPageTitleExample")}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !isImeComposing(event)) {
                event.preventDefault();
                void create();
              }
            }}
          />
          <section
            aria-label={t("wiki.newPagePreviewTitle")}
            className="rounded-panel border border-[color:var(--color-divider)] bg-[color:var(--color-overlay-1)] p-[var(--card-pad)]"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="text-label font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                {t(opens ? "wiki.newPageOpens" : "wiki.newPagePreviewTitle")}
              </h3>
              <span className={cn("font-mono text-caption text-[color:var(--color-text-quaternary)]", opens && "invisible")}>
                {t("wiki.newPageFormat")}
              </span>
            </div>
            {/* No path before a title: an example here reads as the file that will be made. */}
            <p className={cn("mt-2 break-all text-label", isUntitled ? "text-[color:var(--color-text-tertiary)]" : "font-mono text-[color:var(--color-text-secondary)]")}>
              {isUntitled ? t("wiki.newPagePathWaits") : previewPath}
            </p>
            {/* One line, held when it has nothing to say: the dialog is centred, so a line leaving the preview
               would move the field under the caret. `invisible` keeps the height here and below. */}
            <p
              data-testid="library-new-page-note"
              role="status"
              title={existing ? (existing.by === "file" ? t("wiki.newPageSameFile", { title: existing.title }) : `${existing.slug}.md`) : undefined}
              className={cn(
                "mt-1 truncate text-caption",
                "text-[color:var(--color-text-secondary)]",
                !existing && "invisible",
              )}
            >
              {existing?.by === "file" ? t("wiki.newPageSameFile", { title: existing.title })
                : existing ? t.rich("wiki.newPageSameTitle", {
                  path: `${existing.slug}.md`,
                  open: (chunks) => (
                    <button
                      type="button"
                      data-testid="library-new-page-open-same-title"
                      onClick={() => openExisting(existing.slug)}
                      className={controlClass({ shape: "link", size: "sm", tone: "accent", hoverInk: "strong" })}
                    >
                      {chunks}
                    </button>
                  ),
                })
                  : "\u00a0"}
            </p>
            <div className={cn(opens && "invisible")}>
            <p className="mt-2 text-caption text-[color:var(--color-text-tertiary)]">
              {t("wiki.newPageMetadata")}
            </p>
            <p className="mt-3 border-t border-[color:var(--color-border-soft)] pt-3 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
              {t("wiki.newPageStructure")}
            </p>
            <ol className="mt-2 flex flex-col gap-1.5">
              {WIKI_SECTION_ORDER.map((section) => (
                <li
                  key={section}
                  className="text-label text-[color:var(--color-text-secondary)]"
                >
                  {t("wiki.newPageSection." + WIKI_SECTION_MESSAGE_KEYS[section])}
                </li>
              ))}
            </ol>
            </div>
          </section>
          <div className="-mx-4 -mb-4 flex justify-end gap-2 border-t border-[color:var(--color-divider)] px-4 py-3">
            <Button variant="ghost" onClick={close}>
              {t("wiki.newPageCancel")}
            </Button>
            <Button
              data-testid="library-new-page-make"
              type="submit"
              busy={creating}
              busyLabel={t("wiki.newPageCreating")}
              disabled={busy || title.trim() === ""}
            >
              {t(opens ? "wiki.newPageOpen" : "wiki.newPageCreate")}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
