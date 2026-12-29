import { useEffect, useLayoutEffect, useRef, type ChangeEvent, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { useDismissibleMenu } from "@/shared/lib/overlays/use-dismissible-menu";
import { Input } from "@/shared/ui/fields/input";
import { menuRow, menuSurface } from "@/shared/ui/surfaces/menu-surface";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { nameAsTyped, type TypedName } from "../../model/new-branch-name";

/** What stands around the letters of the press before the name: its inset, its gap and its arrow. */
const AROUND_PREFIX = 32;

/** The name of a new branch, with what the repository's own branches begin with as a press before it. */
export function NewBranchField({ value, prefixes, error, onChange }: {
  value: TypedName;
  prefixes: readonly string[];
  error: string | null;
  onChange: (next: TypedName) => void;
}) {
  const t = useTranslations("atlasGit.act");
  const field = useRef<HTMLInputElement>(null);
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  /** Where the cursor belongs once the cleaned text stands. */
  const caret = useRef<number | null>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => {
    if (caret.current !== null) field.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [value]);

  const take = (input: HTMLInputElement) => {
    const next = nameAsTyped(input.value, value, prefixes);
    if (next.rest !== input.value) caret.current = Math.max(0, (input.selectionStart ?? input.value.length) - (input.value.length - next.rest.length));
    onChange(next);
  };
  const onType = (event: ChangeEvent<HTMLInputElement>) => {
    // A syllable that is still being put together would break if its text were changed.
    if ((event.nativeEvent as InputEvent).isComposing) onChange({ ...value, rest: event.target.value });
    else take(event.target);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace" && value.rest === "" && value.prefix !== "" && !isImeComposing(event)) onChange({ prefix: "", rest: "" });
  };
  const choose = (prefix: string) => {
    onChange({ ...value, prefix, isOwn: prefix !== "" });
    setOpen(false);
    field.current?.focus({ preventScroll: true });
  };
  const hasPress = prefixes.length > 0;
  return (
    <div ref={ref} className="relative">
      <Input
        ref={field}
        size="md"
        aria-label={t("branchName")}
        placeholder={t("branchNameHint")}
        value={value.rest}
        error={error}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        onChange={onType}
        onCompositionEnd={(event) => take(event.currentTarget)}
        onKeyDown={onKeyDown}
        style={hasPress ? { paddingLeft: `calc(${value.prefix.length}ch + ${AROUND_PREFIX}px)` } : undefined}
        className="[&_input]:font-mono"
      />
      {hasPress ? (
        <button
          type="button"
          data-testid="git-new-branch-prefix"
          aria-label={t("prefix", { prefix: value.prefix === "" ? t("noPrefix") : value.prefix })}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="absolute top-0 left-0 flex h-8 items-center gap-1 rounded-chip pt-px pr-1.5 pl-2.5 font-mono text-body text-[color:var(--color-text-tertiary)] transition-colors duration-[var(--motion-fast)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
        >
          <span className="whitespace-pre">{value.prefix}</span>
          <ChevronDown aria-hidden size={ICON_SIZE.sm} />
        </button>
      ) : null}
      {open ? (
        <div role="menu" aria-label={t("prefixes")} className={cn(menuSurface("app"), "absolute top-full left-0 z-1 mt-1 min-w-40")}>
          {[...new Set([...prefixes, ...(value.prefix === "" ? [] : [value.prefix]), ""])].map((prefix) => (
            <button key={prefix} type="button" role="menuitemradio" aria-checked={prefix === value.prefix} onClick={() => choose(prefix)} className={menuRow("app")}>
              <span className={cn("min-w-0 flex-1 truncate text-left", prefix !== "" && "font-mono")}>{prefix === "" ? t("noPrefix") : prefix}</span>
              {prefix === value.prefix ? <Check aria-hidden /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
