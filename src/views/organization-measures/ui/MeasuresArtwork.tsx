/** The stages' art: the run chart's axes and target line, faint, with nothing yet read on them. */
export function MeasuresArtwork() {
  const width = 176;
  const height = 104;
  return (
    <div aria-hidden className="flex aspect-[2/1] items-center justify-center">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="text-[color:var(--color-text-quaternary)]">
        <path d={`M12 8V${height - 12}H${width - 8}`} fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" />
        <line x1={12} x2={width - 8} y1={height - 36} y2={height - 36} stroke="currentColor" strokeWidth={1.25} strokeDasharray="6 4" />
        <line x1={width - 40} x2={width - 40} y1={height - 42} y2={height - 30} stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
        <circle cx={36} cy={28} r={6} fill="none" stroke="currentColor" strokeWidth={1.25} />
        <circle cx={36} cy={28} r={10} fill="none" stroke="currentColor" strokeWidth={1} strokeDasharray="2 3" />
      </svg>
    </div>
  );
}
