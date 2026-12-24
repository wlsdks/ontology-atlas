import { useState, type FormEvent } from "react";
import { useTranslations } from "use-intl";

import { VaultConflictError } from "@/entities/vault-session";
import { useEditorSlug } from "@/shared/lib/vault-folder/native-vault/use-editor-slug";
import { useFailureSentence, type FailureCopy } from "@/shared/lib/failures/use-failure-sentence";
import { useHeldValue } from "@/shared/lib/render-timing/use-presence";
import { Button, Dialog } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";

import type { RenameDocTarget } from "../../model/use-doc-write-actions";

export function RenameDocDialog({
  target,
  isTaken,
  onCancel,
  onConfirm,
}: {
  target: RenameDocTarget | null;
  isTaken: (slug: string) => boolean;
  onCancel: () => void;
  onConfirm: (nextSlug: string) => Promise<void>;
}) {
  const held = useHeldValue(target, target?.slug ?? null);
  return (
    <Dialog
      open={target !== null}
      onClose={onCancel}
      labelledBy="docs-rename-dialog-title"
      testId="docs-rename-dialog"
    >
      {held ? (
        <RenameForm
          key={held.slug}
          target={held}
          isTaken={isTaken}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      ) : null}
    </Dialog>
  );
}

function splitAddress(slug: string): { dir: string; name: string } {
  const at = slug.lastIndexOf("/");
  return at === -1 ? { dir: "", name: slug } : { dir: slug.slice(0, at + 1), name: slug.slice(at + 1) };
}

function RenameForm({
  target,
  isTaken,
  onCancel,
  onConfirm,
}: {
  target: RenameDocTarget;
  isTaken: (slug: string) => boolean;
  onCancel: () => void;
  onConfirm: (nextSlug: string) => Promise<void>;
}) {
  const t = useTranslations("docsVault.renameDialog");
  const failureSentence = useFailureSentence();
  const { dir, name: currentName } = splitAddress(target.slug);
  const [name, setName] = useState(currentName);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<FailureCopy | null>(null);

  const asked = useEditorSlug(name);
  const answered = asked.slug !== null;
  const nextName = (asked.slug ?? asked.shown).replace(/^-+|-+$/g, "");
  const nextSlug = `${dir}${nextName}`;
  const unchanged = nextSlug === target.slug;
  const problem = asked.failed
    ? t("errorFailed")
    : !answered
    ? null
    : !nextName
    ? name.trim()
      ? t("errorNoLetters")
      : t("errorEmpty")
    : unchanged
      ? null
      : nextSlug.toLowerCase() === target.slug.toLowerCase()
        ? t("errorCaseOnly")
        : isTaken(nextSlug)
          ? t("errorTaken", { path: `${nextSlug}.md` })
          : null;
  const canConfirm = answered && !saving && !unchanged && problem === null;

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canConfirm) return;
    setSaving(true);
    setFailure(null);
    try {
      await onConfirm(nextSlug);
    } catch (error) {
      setFailure(
        error instanceof VaultConflictError
          ? { sentence: t("errorConflict"), detail: error.message }
          : failureSentence(error, t("errorFailed")),
      );
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <h2
        id="docs-rename-dialog-title"
        className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
      >
        {t("title")}
      </h2>
      <p className="mt-2 text-label leading-prose text-[color:var(--color-text-secondary)]">
        {t("body", { title: target.title })}
      </p>
      <div className="mt-4 flex flex-col gap-3">
        <Input
          label={t("nameLabel")}
          className="w-full"
          value={name}
          spellCheck={false}
          onFocus={(event) => event.target.select()}
          disabled={saving}
          onChange={(event) => {
            setName(event.target.value);
            setFailure(null);
          }}
          data-testid="docs-rename-input"
          error={problem ?? undefined}
          hint={
            problem
              ? undefined
              : unchanged
                ? t("addressCurrent", { path: `${target.slug}.md` })
                : t("addressHint", { path: `${nextSlug}.md` })
          }
        />
        <p
          data-testid="docs-rename-referrers"
          className="text-label leading-prose text-[color:var(--color-text-tertiary)]"
        >
          {target.referrerCount > 0
            ? t("referrers", { count: target.referrerCount })
            : t("referrersNone")}
        </p>
        {failure ? (
          <p
            role="alert"
            data-testid="docs-rename-failure"
            data-failure-detail={failure.detail ?? undefined}
            className="text-label leading-prose text-[color:var(--color-status-danger)]"
          >
            {failure.sentence}
          </p>
        ) : null}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" disabled={saving} onClick={onCancel} data-testid="docs-rename-cancel">
          {t("cancel")}
        </Button>
        <Button type="submit" variant="primary" busy={saving} busyLabel={t("confirming")} disabled={!canConfirm} data-testid="docs-rename-confirm">
          {t("confirm")}
        </Button>
      </div>
    </form>
  );
}
