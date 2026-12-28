import type { ReactNode } from "react";

import { Dialog, type DialogProps } from "@/shared/ui/surfaces/dialog";

const WINDOW =
  "max-h-[calc(100dvh-2rem)] w-[min(520px,calc(100vw-2rem))] overflow-y-auto overscroll-contain border-0 bg-[color:var(--color-elevated)] p-7 shadow-[var(--shadow-elevation-3),inset_0_1px_0_var(--color-overlay-2)] outline outline-1 outline-transparent";

/** The window every question of the Git screen stands in, over a page that stays readable. What it holds takes the keyboard (`useFirstPress`). */
export function QuestionWindow(props: Pick<DialogProps, "open" | "onClose" | "testId"> & { titleId: string; children: ReactNode }) {
  const { titleId, children, ...dialog } = props;
  return (
    <Dialog {...dialog} labelledBy={titleId} initialFocus="none" scrim="light" className={WINDOW}>
      {children}
    </Dialog>
  );
}
