/** The stage's art: a line of days, faint, with today's tick and three promises not yet read onto it. */
export function TodayArtwork() {
  const width = 176;
  const height = 104;
  const line = 56;
  return (
    <div aria-hidden className="flex aspect-[2/1] items-center justify-center">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="text-[color:var(--color-text-quaternary)]">
        <line x1={8} x2={width - 8} y1={line} y2={line} stroke="currentColor" strokeWidth={1.25} strokeLinecap="round" />
        <line x1={72} x2={72} y1={line - 14} y2={line + 14} stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" />
        {[36, 116, 148].map((x) => (
          <rect key={x} x={x - 5} y={line - 5} width={10} height={10} rx={2.5} fill="var(--color-canvas)" stroke="currentColor" strokeWidth={1.5} />
        ))}
      </svg>
    </div>
  );
}
