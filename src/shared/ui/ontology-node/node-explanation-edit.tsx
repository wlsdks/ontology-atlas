import { remarkSectionHeadings } from "@/shared/lib/vault-document/concept-sections";
import { useSectionHeading } from "@/shared/lib/vault-document/use-section-heading";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { PencilLine } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { cn } from "@/shared/lib/cn";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { caretAfterText } from "@/shared/lib/focus-intent/caret-after-text";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { closeKeepingUnsavedText, useUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { MARKDOWN_PROSE_CLASS } from "@/shared/ui/tokens/markdown-prose";
import { Button } from '@/shared/ui/controls/button';
import { Textarea } from '@/shared/ui/fields/input';

/**
 * Read, edit and save for a node's prose body. Saving belongs to the caller, which keeps the
 * frontmatter; labels are props. In `shared/ui` because a widget cannot import from a view.
 * Cmd/Ctrl+Enter saves; Enter inserts a newline. With `drafts`, Escape or leaving closes the editor and
 * the words wait to be gone on with or discarded; words nobody keeps are asked about first.
 * `value` changing under the editor is the file changing elsewhere: untouched text follows it, typed
 * text stays and is saved over it only by the button that says so.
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
  /** The file changed elsewhere while text was being typed, and the two texts to choose from. */
  conflict: { says: string; takeFile: string; keepMine: string; fileShown: string; backToMine: string };
  /** The file is gone, so nothing here can be saved. */
  gone: { says: string; copy: string; copied: string; copyFailed: string };
  /** Words that are kept but not saved, and the two ways on from them. */
  unsaved: { says: string; goOn: string; discard: string };
}

interface KeptWords {
  text: string;
  startedFrom: string;
  aside: string | null;
}

export interface NodeExplanationDrafts {
  /** The words left here before, or null. */
  waiting: KeptWords | null;
  /** No way leads back to a draft, so leaving still asks. */
  isGone: boolean;
  /** Answers whether the words are really kept. */
  keep: (words: KeptWords) => boolean;
  forget: () => void;
  /** `saved` is in the file now: words kept since the save began stay. */
  settle: (saved: string) => void;
  /** Says an open editor holds words; the returned call ends that. */
  hold: () => () => void;
}

export function NodeExplanationEdit({
  value,
  onSave,
  labels,
  drafts,
  onLeftWithDraft,
}: {
  value: string;
  onSave: (next: string) => void | Promise<void>;
  labels: NodeExplanationEditLabels;
  drafts?: NodeExplanationDrafts;
  /** The whole editor went away while its words were kept, so the person is told elsewhere. */
  onLeftWithDraft?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  /** The file's text the draft was made from, or was last held against. */
  const [startedFrom, setStartedFrom] = useState(value);
  /** Whether the draft holds words of the person's that a change of the file must not replace. */
  const [typed, setTyped] = useState(false);
  /** The person's text, put aside while they read the file's. */
  const [heldMine, setHeldMine] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Why the last save was refused, when the failure has a sentence of its own. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const failureSentence = useFailureSentence();
  const sectionHeading = useSectionHeading(drafts?.waiting?.text ?? value);
  const editButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const headingId = useId();
  const dirty = draft !== value || heldMine !== null;
  /** Whether the last words typed were kept as a draft. */
  const [stored, setStored] = useState(false);
  const isGone = drafts?.isGone ?? false;
  const isKept = stored && drafts !== undefined && !isGone;
  // A file written anew leaves the folder for a moment; only one that stays away is called gone.
  const showsGone = useDelayedVisible(isGone);
  const { state: copied, copy } = useCopyFeedback();
  const holds = editing && dirty;
  useUnsavedText(holds && !isKept);
  const hold = drafts?.hold;
  useEffect(() => (holds ? hold?.() : undefined), [hold, holds]);
  const onUnmount = useEffectEvent(() => {
    if (holds && isKept && !saving) onLeftWithDraft?.();
  });
  useEffect(() => () => onUnmount(), []);
  const keep = (text: string, from: string, aside: string | null) => {
    if (!drafts) return;
    if (text === value && aside === null) drafts.forget();
    else setStored(drafts.keep({ text, startedFrom: from, aside }));
  };
  const changedElsewhere = editing && !saving && value !== startedFrom;
  if (changedElsewhere && (!typed || draft === value)) {
    setStartedFrom(value);
    setDraft(value);
  }
  const conflict = changedElsewhere && typed && draft !== value;
  useEffect(() => {
    if (!editing && restoreFocus.current) {
      restoreFocus.current = false;
      editButton.current?.focus();
    }
  }, [editing]);

  const type = (next: string) => {
    setDraft(next);
    setTyped(conflict || next !== startedFrom);
    keep(next, startedFrom, heldMine);
  };
  const beginEdit = () => {
    setDraft(value);
    setStartedFrom(value);
    setTyped(false);
    setHeldMine(null);
    setRefusal(null);
    setEditing(true);
  };
  const goOn = (words: KeptWords) => {
    setDraft(words.text);
    setStartedFrom(words.startedFrom);
    setTyped(words.text !== words.startedFrom);
    setHeldMine(words.aside);
    setStored(true);
    setRefusal(null);
    setEditing(true);
  };
  const leave = () => {
    restoreFocus.current = true;
    setEditing(false);
  };
  const cancel = () => {
    leave();
    drafts?.forget();
  };
  const discardWaiting = () => {
    drafts?.forget();
    editButton.current?.focus();
  };
  const showFileText = () => {
    setHeldMine(draft);
    setDraft(value);
    setStartedFrom(value);
    setTyped(false);
    keep(value, value, draft);
  };
  const backToMine = () => {
    const mine = heldMine ?? value;
    setDraft(mine);
    setTyped(true);
    setHeldMine(null);
    keep(mine, startedFrom, null);
  };
  /*
   * A refused save keeps the editor open with the draft. The caller says why in a notice that
   * leaves by itself; a reason the failures catalogue knows stays here until the next save.
   */
  const commit = async () => {
    setSaving(true);
    setRefusal(null);
    try {
      await onSave(draft);
      // Words put aside are in no file yet, so they outlive this save.
      if (heldMine === null || heldMine === draft || !drafts?.keep({ text: heldMine, startedFrom: draft, aside: null })) drafts?.settle(draft);
      leave();
    } catch (error) {
      const read = failureSentence(error, '');
      setRefusal(read.code === null ? null : read.sentence);
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    const waiting = drafts?.waiting ?? null;
    const shown = waiting?.text ?? value;
    return (
      <div data-testid="node-explanation-read">
        <div className="flex items-center justify-between gap-2">
          <span className="text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
            {labels.heading}
          </span>
          <Button ref={editButton} variant="ghost" size="sm" className="-mr-2" onClick={() => (waiting ? goOn(waiting) : beginEdit())} data-testid="node-explanation-edit-button">
            <PencilLine size={ICON_SIZE.sm} aria-hidden />
            {waiting ? labels.unsaved.goOn : labels.edit}
          </Button>
        </div>
        {waiting ? (
          <div data-testid="node-explanation-waiting" className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
            <p role="status" className="break-keep text-label leading-label text-[color:var(--color-amber-docs-a95)]">{labels.unsaved.says}</p>
            <Button variant="ghost" size="sm" className="-mr-2" onClick={discardWaiting} data-testid="node-explanation-discard">
              {labels.unsaved.discard}
            </Button>
          </div>
        ) : null}
        {/* Rendered, not transcribed: node bodies are Markdown. The textarea edits the source. */}
        {shown ? (
          <div
            data-testid="node-explanation-rendered"
            className={cn(
              "mt-2 max-w-[var(--measure-prose)] [overflow-wrap:anywhere] text-body leading-body text-[color:var(--color-text-secondary)]",
              MARKDOWN_PROSE_CLASS,
            )}
          >
            <ReactMarkdown remarkPlugins={[remarkGfm, () => remarkSectionHeadings(sectionHeading)]}>{shown}</ReactMarkdown>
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
        ref={caretAfterText}
        autoFocus
        disabled={saving}
        rows={6}
        autoGrow
        maxRows={20}
        placeholder={labels.placeholder}
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
          if (isImeComposing(e)) return;
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            if (draft !== value && !conflict) void commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            if (!dirty) cancel();
            else if (isKept) leave();
            else closeKeepingUnsavedText(cancel);
          }
        }}
        data-testid="node-explanation-input"
      />
      {/* Under the text and in view while a long one is written, away from the window's own close button. */}
      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 bg-[color:var(--color-panel)] py-2">
        {showsGone ? (
          <p role="status" data-testid="node-explanation-gone" className="w-full break-keep text-label leading-label text-[color:var(--color-status-warning)]">
            {labels.gone.says}
          </p>
        ) : null}
        {refusal && !conflict ? (
          <p data-testid="node-explanation-refusal" className="w-full break-keep text-label leading-label text-[color:var(--color-status-danger)] [overflow-wrap:anywhere]">
            {refusal}
          </p>
        ) : null}
        {conflict || heldMine !== null ? (
          <div data-testid="node-explanation-conflict" className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 break-keep text-label leading-label text-[color:var(--color-text-secondary)]">
            <p role="status">{conflict ? labels.conflict.says : labels.conflict.fileShown}</p>
            <Button variant="outline" size="sm" onClick={conflict ? showFileText : backToMine}>
              {conflict ? labels.conflict.takeFile : labels.conflict.backToMine}
            </Button>
          </div>
        ) : null}
        <span className="mr-auto min-w-0 text-label text-[color:var(--color-text-tertiary)]">{conflict || showsGone ? null : labels.keysHint}</span>
        <Button variant="ghost" size="sm" onClick={cancel} disabled={saving} data-testid="node-explanation-cancel">
          {dirty ? labels.unsaved.discard : labels.cancel}
        </Button>
        {showsGone ? (
          <Button variant="primary" size="sm" aria-live="polite" onClick={() => void copy(draft)} data-testid="node-explanation-copy">
            {copied === "copied" ? labels.gone.copied : copied === "failed" ? labels.gone.copyFailed : labels.gone.copy}
          </Button>
        ) : (
          <Button variant="primary" size="sm" onClick={() => void commit()} busy={saving} busyLabel={labels.saving} disabled={draft === value} data-testid="node-explanation-save">
            {conflict ? labels.conflict.keepMine : labels.save}
          </Button>
        )}
      </div>
    </div>
  );
}
