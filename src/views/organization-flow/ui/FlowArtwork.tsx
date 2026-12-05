/**
 * The stage's art, the screen's own: three steps and the arrows between them in the three
 * strokes, two in one row and one in the row below, the way Flow draws a process.
 */
export function FlowArtwork() {
  const width = 200;
  const height = 104;
  const ink = 'var(--color-text-tertiary)';
  return (
    <div aria-hidden className="flex items-center justify-center">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <line x1={8} x2={width - 8} y1={58} y2={58} stroke="var(--color-border-soft)" strokeWidth={1} />
        {/* Seen: solid, straight along the first row. */}
        <path d="M44 30H96" fill="none" stroke="var(--color-text-secondary)" strokeWidth={1.6} />
        <polygon points="102,30 95,26.6 95,33.4" fill="var(--color-text-secondary)" />
        {/* Written: dashed, down a round corner into the row below. */}
        <path d="M130 30H138Q150 30 150 42V68Q150 80 158 80H160" fill="none" stroke={ink} strokeWidth={1.25} strokeDasharray="5 4" />
        <polygon points="166,80 159,76.6 159,83.4" fill={ink} />
        <circle cx={24} cy={30} r={13} fill="var(--organization-map-node-fill)" stroke="var(--color-text-quaternary)" strokeWidth={1.2} />
        <circle cx={116} cy={30} r={13} fill="var(--organization-map-node-fill)" stroke="var(--color-text-quaternary)" strokeWidth={1.2} />
        {/* Said: the step only a speaker named, its ring dotted. */}
        <circle cx={180} cy={80} r={13} fill="var(--organization-map-node-fill)" stroke="var(--color-text-quaternary)" strokeWidth={1.4} strokeDasharray="0.01 3.6" strokeLinecap="round" />
      </svg>
    </div>
  );
}
