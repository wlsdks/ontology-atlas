/** What waits for the person or went wrong, marked in the gutter before a line's text edge. Still, so that it does not pull at the eye while they read. */
export function GutterDot() {
  return (
    <span aria-hidden data-attention-dot className="absolute -left-7 flex h-5 w-4 items-center justify-center">
      <span className="size-2 rounded-full bg-[color:var(--color-status-warning)]" />
    </span>
  );
}
