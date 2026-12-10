/** Lines added and removed; the sign carries which, and a side with nothing is not drawn. */
export function LineDelta({ delta }: { delta: { added: number; removed: number } | null }) {
  if (!delta) return null;
  const sides = [delta.added > 0 ? `+${delta.added}` : null, delta.removed > 0 ? `−${delta.removed}` : null].filter(Boolean);
  if (sides.length === 0) return null;
  return (
    <span className="font-mono text-label whitespace-nowrap text-[color:var(--color-text-secondary)] tabular-nums">
      {sides.join(" ")}
    </span>
  );
}
