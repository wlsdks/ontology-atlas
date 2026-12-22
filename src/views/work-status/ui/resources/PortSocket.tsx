/** A socket in the holder's colour. */
export function PortSocket({ colour }: { colour: string }) {
  return (
    <svg aria-hidden width="44" height="38" viewBox="0 0 44 38" className="block flex-none">
      <rect x="1" y="1" width="42" height="36" rx="8" fill="var(--color-canvas)" stroke={colour} strokeWidth="2" />
      {[10, 17, 24, 31].map(x => <rect key={x} x={x} y="7" width="3" height="9" fill={colour} />)}
      <rect x="14" y="28" width="16" height="3" fill={colour} />
    </svg>
  );
}
