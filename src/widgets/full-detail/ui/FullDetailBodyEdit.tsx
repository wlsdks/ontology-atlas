import { useMemo } from "react";
import { useTranslations } from "use-intl";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { inLineFeeds } from "@/entities/docs-vault";
import { cn } from "@/shared/lib/cn";
import { commandKey } from "@/shared/lib/keyboard/command-key";
import { useToast } from "@/shared/ui";
import { NodeExplanationEdit, type NodeExplanationEditLabels } from "@/shared/ui/ontology-node/node-explanation-edit";
import { MARKDOWN_PROSE_CLASS } from "@/shared/ui/tokens/markdown-prose";
import { useBodyDraft, type BodyDocument } from "../model/use-body-draft";

/**
 * The concept's body, written in place. Words that are not saved wait in the draft Documents keeps for
 * the same document; a draft that changes more than the body is gone on with there. Keyed by document.
 */
export function FullDetailBodyEdit({ document: read, onSave }: { document: BodyDocument; onSave: (next: string) => void | Promise<void> }) {
  const t = useTranslations("fullDetail.body");
  const tEditor = useTranslations("vaultWidgets.editor");
  const tFile = useTranslations("vaultWidgets.documentHead");
  const { show } = useToast();
  const document = useMemo(() => ({ ...read, raw: inLineFeeds(read.raw), body: inLineFeeds(read.body) }), [read]);
  const { reading, isElsewhere, drafts } = useBodyDraft(document);
  const labels: NodeExplanationEditLabels = useMemo(
    () => ({
      heading: t("title"),
      edit: t("edit"),
      save: t("save"),
      cancel: t("cancel"),
      placeholder: t("placeholder"),
      empty: t("empty"),
      saving: t("saving"),
      keysHint: t("keysHint", { key: commandKey() }),
      conflict: {
        says: tEditor("saveConflict"),
        takeFile: tEditor("conflictTakeFile"),
        keepMine: tEditor("conflictKeepMine"),
        fileShown: tEditor("conflictFileShown"),
        backToMine: tEditor("conflictBackToMine"),
      },
      gone: { says: t("gone"), copy: tEditor("gone.copy"), copied: tEditor("gone.copied"), copyFailed: tEditor("gone.copyFailed") },
      unsaved: { says: tFile("unsaved"), goOn: t("goOn"), discard: t("discard") },
    }),
    [t, tEditor, tFile],
  );
  if (reading || isElsewhere) {
    return (
      <div data-testid="full-detail-body-elsewhere">
        <p className="flex min-h-8 items-center text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{t("title")}</p>
        {isElsewhere ? (
          <p role="status" className="mt-1 break-keep text-label leading-label text-[color:var(--color-amber-docs-a95)]">{t("draftInDocuments")}</p>
        ) : null}
        <div className={cn("mt-2 max-w-[var(--measure-prose)] text-body leading-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]", MARKDOWN_PROSE_CLASS)}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{document.body}</ReactMarkdown>
        </div>
      </div>
    );
  }
  return (
    <NodeExplanationEdit
      value={document.body}
      onSave={onSave}
      labels={labels}
      drafts={drafts}
      onLeftWithDraft={() => show(t("leftWithDraft"), "info")}
    />
  );
}
