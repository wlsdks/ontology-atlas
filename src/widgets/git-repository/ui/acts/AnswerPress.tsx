import { useEffect, useRef, type ComponentProps } from "react";

import { Button } from "@/shared/ui";

/** The way back from an act, in the head that says what it came to. The press that began the act is gone by then, so the keyboard goes here. */
export function AnswerPress(props: Omit<ComponentProps<typeof Button>, "ref" | "size" | "variant">) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const active = document.activeElement;
    if (active === null || active === document.body) ref.current?.focus({ preventScroll: true });
  }, []);
  return <Button ref={ref} size="sm" variant="outline" data-testid="git-answer-press" {...props} />;
}
