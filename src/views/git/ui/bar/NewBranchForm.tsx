import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";
import { menuSurface } from "@/shared/ui/surfaces/menu-surface";

/** What a new branch is asked with. */
export interface NewBranch {
  /** Typed already, in the list of branches. */
  name: string;
  /** Another commit than the checked-out one, as a tag is; `null` for that one. */
  start: { name: string; commit: string } | null;
}

/** One field under the title bar: the name of a branch that is made and gone to at once. */
export function NewBranchForm({ asked, from, files, isBusy, waits, onCreate, onCancel }: {
  asked: NewBranch;
  /** The branch, tag or commit it starts from, by name. */
  from: string;
  /** Uncommitted files, which come along. */
  files: number;
  isBusy: boolean;
  /** Why no branch can be made now. */
  waits: string | null;
  /** Answers why the name cannot be taken; `null` once it is made or something else stands against it. */
  onCreate: (name: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const t = useTranslations("atlasGit.act");
  const [name, setName] = useState(asked.name);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "" || isBusy || waits !== null) return;
    setError(await onCreate(name.trim()));
  };
  return (
    <form onSubmit={(event) => void submit(event)} data-testid="git-new-branch-form" className={cn(menuSurface("app"), "absolute top-full right-0 z-10 mt-1.5 w-[min(360px,calc(100vw-6rem))] p-4 text-left whitespace-normal")}>
      <Input
        ref={field}
        size="sm"
        aria-label={t("branchName")}
        placeholder="feat/…"
        value={name}
        error={error}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
        className="[&_input]:font-mono"
      />
      <p className="mt-2.5 text-body text-pretty text-[color:var(--color-text-secondary)]">
        {waits ?? t.rich("startsFrom", { from, count: files, b: (words) => <span className="font-mono text-label">{words}</span> })}
      </p>
      <div className="mt-3.5 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>{t("cancel")}</Button>
        <Button size="sm" type="submit" disabled={name.trim() === "" || waits !== null} busy={isBusy}>{t("createAndSwitch")}</Button>
      </div>
    </form>
  );
}
