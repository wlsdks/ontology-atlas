import { useEffect, useId, useRef, useState } from "react";
import { PencilLine } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { cn } from "@/shared/lib/cn";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { closeKeepingUnsavedText, useUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { MARKDOWN_PROSE_CLASS } from "@/shared/ui/tokens/markdown-prose";
import { Button } from '@/shared/ui/controls/button';
import { Textarea } from '@/shared/ui/fields/input';

/**
 * Read, edit and save for a node's prose body. Saving belongs to the caller, which keeps the
 * frontmatter; labels are props. In `shared/ui` because a widget cannot import from a view.
 * Cmd/Ctrl+Enter saves; Escape cancels, asking first when the text changed; Enter inserts a newline.
 */
export interface NodeExplanationEditLabels {
  heading: string;
  edit: string;
  save: string;
  cancel: string;
  placeholder: string;
  empty: string;
  saving: string;
  /** Which keys save. */
  keysHint: string;
}

export function NodeExplanationEdit({
  value,
  onSave,
  labels,
}: {
  value: string;
  onSave: (next: string) => void | Promise<void>;
  labels: NodeExplanationEditLabels;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const headingId = useId();
  useUnsavedText(editing && draft !== value);
  useEffect(() => {
    if (!editing && restoreFocus.current) {
      restoreFocus.current = false;
      editButton.current?.focus();
    }
  }, [editing]);

  const beginEdit = () => {
    setDraft(value);
    setEditing(true);
  };
  const cancel = () => {
    restoreFocus.current = true;
    setEditing(false);
    setDraft(value);
  };
  /*
   * A refused save keeps the editor open with the draft; the caller says why, since this
   * primitive has no strings.
   */
  const commit = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      restoreFocus.current = true;
      setEditing(false);
    } catch {
      // The draft is still the person's, and the caller has reported the refusal.
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <div data-testid="node-explanation-read">
        <div className="flex items-center justify-between gap-2">
          <span className="text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
            {labels.heading}
          </span>
          <Button ref={editButton} variant="ghost" size="sm" className="-mr-2" onClick={beginEdit} data-testid="node-explanation-edit-button">
            <PencilLine size={ICON_SIZE.sm} aria-hidden />
            {labels.edit}
          </Button>
        </div>
        {/* Rendered, not transcribed: node bodies are Markdown. The textarea edits the source. */}
        {value ? (
          <div
            data-testid="node-explanation-rendered"
            className={cn(
              "mt-2 max-w-[var(--measure-prose)] [overflow-wrap:anywhere] text-body leading-body text-[color:var(--color-text-secondary)]",
              MARKDOWN_PROSE_CLASS,
            )}
          >
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{value}</ReactMarkdown>
          </div>
        ) : (
          <p className="mt-2 text-body italic leading-body text-[color:var(--color-text-quaternary)]">
            {labels.empty}
          </p>
        )}
      </div>
    );
  }

  return (
    <div data-testid="node-explanation-edit">
      <span id={headingId} className="flex min-h-8 items-center text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
        {labels.heading}
      </span>
      <Textarea
        labelledBy={headingId}
        className="mt-2 w-full"
        value={draft}
        autoFocus
        disabled={saving}
        rows={6}
        autoGrow
        maxRows={20}
        placeholder={labels.placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
          if (isImeComposing(e)) return;
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            if (draft !== value) void commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            if (draft === value) cancel();
            else closeKeepingUnsavedText(cancel);
          }
        }}
        data-testid="node-explanation-input"
      />
      {/* Under the text and in view while a long one is written, away from the window's own close button. */}
      <div className="sticky bottom-0 flex items-center gap-2 bg-[color:var(--color-panel)] py-2">
        <span className="mr-auto min-w-0 text-label text-[color:var(--color-text-tertiary)]">{labels.keysHint}</span>
        <Button variant="ghost" size="sm" onClick={cancel} disabled={saving} data-testid="node-explanation-cancel">
          {labels.cancel}
        </Button>
        <Button variant="primary" size="sm" onClick={() => void commit()} disabled={saving || draft === value} data-testid="node-explanation-save">
          {saving ? labels.saving : labels.save}
        </Button>
      </div>
    </div>
  );
}
