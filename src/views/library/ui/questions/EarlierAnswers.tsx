import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { useTranslations } from "use-intl";

import { menuItemForKey } from "@/shared/lib/keyboard/menu-keys";
import { cn } from "@/shared/lib/cn";
import { Surface } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { menuRow, menuRowNote, menuSurface } from "@/shared/ui/surfaces/menu-surface";
import { transientSurface } from "@/shared/ui/surfaces/transient-surface";

/** Another answer to the same question: its own first sentence, and when it was written. */
export interface AnswerLink {
  slug: string;
  says: string;
  when: string | null;
}

/** How many answers this one took the place of: one opens, more open a menu of them, newest first. */
export function EarlierAnswers({ answers, onOpen, className, t }: {
  answers: readonly AnswerLink[];
  onOpen: (slug: string) => void;
  /** The look of the facts it stands among. */
  className: string;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLElement>(null);
  const menuId = useId();
  const sole = answers.length === 1 ? answers[0]! : null;

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!open) return;
    const item = menuItemForKey(menuRef.current, event.key);
    if (item) {
      event.preventDefault();
      item.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <span ref={containerRef} onKeyDown={onKeyDown} className="relative flex-none">
      <button
        ref={triggerRef}
        type="button"
        data-testid="answer-earlier"
        aria-haspopup={sole ? undefined : "menu"}
        aria-expanded={sole ? undefined : open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (sole ? onOpen(sole.slug) : setOpen((current) => !current))}
        className={controlClass({ shape: "link", tone: "secondary", hoverInk: "strong", className })}
      >
        {t("answers.earlier", { count: answers.length })}
      </button>
      {sole ? null : (
        <Surface
          ref={menuRef}
          id={menuId}
          open={open}
          origin="top left"
          role="menu"
          aria-label={t("answers.earlier", { count: answers.length })}
          data-testid="answer-earlier-menu"
          {...transientSurface("menu")}
          className={cn(menuSurface("app"), "absolute top-full left-0 z-10 mt-1.5 flex w-100 max-w-[60vw] flex-col")}
        >
          {answers.map((answer) => (
            <button
              key={answer.slug}
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-testid="answer-earlier-open"
              title={answer.says}
              onClick={() => {
                setOpen(false);
                onOpen(answer.slug);
              }}
              className={menuRow("app", { className: "w-full text-left" })}
            >
              <span className="min-w-0 flex-1 truncate">{answer.says}</span>
              {answer.when ? <span className={cn("flex-none tabular-nums", menuRowNote("app"))}>{answer.when}</span> : null}
            </button>
          ))}
        </Surface>
      )}
    </span>
  );
}
