/**
 * The four concept-kind primitives as SVG path data on the 20-unit grid, so every glyph is drawn
 * from the same shapes the map draws. Coordinates round to hundredths, the precision the specs use.
 */

const round = (value: number) => Number(value.toFixed(2));

/** A point-up hexagon of circumradius `r`: the project kind. */
export function hexagon(cx: number, cy: number, r: number): string {
  const corners = Array.from({ length: 6 }, (_, i) => {
    const angle = ((i * 60 - 90) * Math.PI) / 180;
    return `${round(cx + r * Math.cos(angle))} ${round(cy + r * Math.sin(angle))}`;
  });
  return `M${corners.join("L")}z`;
}

/** A circle as two half arcs: the capability kind. */
export function circle(cx: number, cy: number, r: number): string {
  return `M${round(cx - r)} ${cy}a${r} ${r} 0 1 0 ${round(2 * r)} 0a${r} ${r} 0 1 0 ${round(-2 * r)} 0z`;
}

/** A rectangle with corner radius `r`: the domain kind when wide, the element kind when square. */
export function roundedRect(x: number, y: number, width: number, height: number, r: number): string {
  const across = round(width - 2 * r);
  const down = round(height - 2 * r);
  return (
    `M${round(x + r)} ${y}h${across}a${r} ${r} 0 0 1 ${r} ${r}v${down}a${r} ${r} 0 0 1 ${-r} ${r}` +
    `h${-across}a${r} ${r} 0 0 1 ${-r} ${-r}v${-down}a${r} ${r} 0 0 1 ${r} ${-r}z`
  );
}

/** A line from the rim of a circle at (hx, hy) radius `hr` to the point (nx, ny). */
export function spoke(hx: number, hy: number, hr: number, nx: number, ny: number): string {
  const length = Math.hypot(nx - hx, ny - hy);
  const ux = (nx - hx) / length;
  const uy = (ny - hy) / length;
  return `M${round(hx + hr * ux)} ${round(hy + hr * uy)}L${nx} ${ny}`;
}
