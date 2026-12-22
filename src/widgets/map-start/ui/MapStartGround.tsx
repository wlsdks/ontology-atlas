const lines = (color: string) => `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to bottom, ${color} 1px, transparent 1px)`;

/** The Flat view's own grid, so the ground is already there when the first concept is drawn on it. */
export function MapStartGround() {
  return (
    <div
      aria-hidden
      className="absolute inset-0 bg-[color:var(--color-map-ground)]"
      style={{
        backgroundImage: `${lines('var(--map-grid-major)')}, ${lines('var(--map-grid-minor)')}`,
        backgroundSize: '120px 120px, 120px 120px, 24px 24px, 24px 24px',
      }}
    />
  );
}
