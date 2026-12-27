import { useEffect } from "react";

const EDITABLE = "input:read-write, textarea:read-write, [contenteditable]:read-write";

function keepTheScreen(event: KeyboardEvent) {
  if (event.key !== "Backspace") return;
  const isEditing = event.target instanceof Element && event.target.closest(EDITABLE) !== null;
  if (!isEditing) event.preventDefault();
}

/** The app's web view goes back a screen on a Backspace that no field takes. */
export function useBackspaceStays() {
  useEffect(() => {
    window.addEventListener("keydown", keepTheScreen);
    return () => window.removeEventListener("keydown", keepTheScreen);
  }, []);
}
