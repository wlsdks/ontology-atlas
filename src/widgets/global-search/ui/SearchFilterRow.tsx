import { useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTranslations } from "use-intl";
import type { FilterChoice, FilterKeyName } from "@/shared/lib/open-vault/open-vault-protocol";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { FilterPill } from "@/shared/ui/controls/filter-pill";
import { valuesOf } from "../lib/search-filters";

export interface SearchFilterRowProps {
  keys: readonly FilterKeyName[];
  applied: readonly FilterChoice[];
  openKey: FilterKeyName | null;
  /** The pill the row's one tab stop sits on. */
  focusKey: FilterKeyName;
  labelOf: (key: FilterKeyName) => string;
  valueName: (choice: FilterChoice) => string;
  /** Relations with no concept selected says what it needs. */
  relationHint: string | null;
  /** The selected concept's name, which an applied Relations value leads with. */
  relationConcept: string | null;
  onOpen: (key: FilterKeyName, by: "pointer" | "keyboard") => void;
  onRemove: (key: FilterKeyName) => void;
  onFocusKey: (key: FilterKeyName) => void;
  onLeave: () => void;
  pillRefs: React.RefObject<Map<FilterKeyName, HTMLButtonElement>>;
}

/**
 * The map palette's filter pills: one tab stop, moved by the arrows, Home and End; Enter, Space or
 * Down opens a pill's values; Delete or Backspace removes an applied one, and focus stays.
 */
export function SearchFilterRow({
  keys,
  applied,
  openKey,
  focusKey,
  labelOf,
  valueName,
  relationHint,
  relationConcept,
  onOpen,
  onRemove,
  onFocusKey,
  onLeave,
  pillRefs,
}: SearchFilterRowProps) {
  const t = useTranslations("searchWidgets.globalSearch.filters");
  const rowRef = useRef<HTMLDivElement | null>(null);
  const focusAt = (index: number) => {
    const key = keys[(index + keys.length) % keys.length];
    if (!key) return;
    onFocusKey(key);
    pillRefs.current.get(key)?.focus();
  };
  const keyDown = (key: FilterKeyName, event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (isImeComposing(event)) return;
    const at = keys.indexOf(key);
    switch (event.key) {
      case "ArrowRight":
        focusAt(at + 1);
        break;
      case "ArrowLeft":
        focusAt(at - 1);
        break;
      case "Home":
        focusAt(0);
        break;
      case "End":
        focusAt(keys.length - 1);
        break;
      case "Enter":
      case " ":
      case "ArrowDown":
        onOpen(key, "keyboard");
        break;
      case "Delete":
      case "Backspace":
        if (valuesOf(applied, key).length === 0) return;
        onRemove(key);
        break;
      case "Escape":
        onLeave();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div
      ref={rowRef}
      role="group"
      aria-label={t("ariaLabel")}
      data-testid="global-search-filter-row"
      className="flex flex-wrap gap-2 border-b border-[color:var(--color-border-soft)] px-4 py-2"
    >
      {keys.map((key) => {
        const values = valuesOf(applied, key);
        const label = labelOf(key);
        const isRelation = key === "relation";
        const names = values.map(valueName).join(", ");
        const value = values.length === 0 ? undefined : isRelation && relationConcept ? relationConcept : names;
        const suffix = values.length > 0 && isRelation && relationConcept ? `· ${names}` : undefined;
        const whole = value === undefined ? undefined : suffix ? `${value} ${suffix}` : value;
        const hint = values.length === 0 && isRelation ? relationHint ?? undefined : undefined;
        const name = whole !== undefined ? t("pill", { filter: label, value: whole }) : hint ? t("pill", { filter: label, value: hint }) : label;
        return (
          <FilterPill
            key={key}
            ref={(element) => {
              if (element) pillRefs.current.set(key, element);
              else pillRefs.current.delete(key);
            }}
            filterKey={key}
            label={label}
            value={value}
            suffix={suffix}
            hint={hint}
            name={name}
            removeLabel={whole !== undefined ? t("remove", { filter: label, value: whole }) : undefined}
            open={openKey === key}
            tabIndex={focusKey === key ? 0 : -1}
            onOpen={() => onOpen(key, "pointer")}
            onRemove={() => onRemove(key)}
            onKeyDown={(event) => keyDown(key, event)}
            onFocus={() => onFocusKey(key)}
          />
        );
      })}
    </div>
  );
}
