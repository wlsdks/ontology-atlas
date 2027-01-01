import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { Dialog, type DialogProps } from "@/shared/ui/surfaces/dialog";

const WINDOW =
  "max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain border-0 bg-[color:var(--color-elevated)] shadow-[var(--shadow-elevation-3),inset_0_1px_0_var(--color-overlay-2)] outline outline-1 outline-transparent";

const ROOM = {
  wide: "w-[min(520px,calc(100vw-2rem))] p-7",
  /** For a short list of names. */
  narrow: "w-[min(480px,calc(100vw-2rem))] px-6 pt-5.5 pb-5",
} as const;

/** The window every question of the Git screen stands in, over a page that stays readable. What it holds takes the keyboard (`useFirstPress`). */
export function QuestionWindow(props: Pick<DialogProps, "open" | "onClose" | "testId"> & { titleId: string; size?: keyof typeof ROOM; children: ReactNode }) {
  const { titleId, size = "wide", children, ...dialog } = props;
  return (
    <Dialog {...dialog} labelledBy={titleId} initialFocus="none" scrim="light" className={cn(WINDOW, ROOM[size])}>
      {children}
    </Dialog>
  );
}
