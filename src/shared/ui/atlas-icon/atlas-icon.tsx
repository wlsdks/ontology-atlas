import { ATLAS_GLYPHS, GLYPH_GRID, type AtlasGlyph, type AtlasIconName } from "./atlas-glyphs";

/*
 * The pen width is set once on the root and scales with the viewBox, so `--icon-stroke` reads at
 * its own value at the 20px grid size and stays in proportion at 16px. The fallback keeps the
 * module drawable outside Atlas's stylesheet.
 */
const PEN_STYLE = { strokeWidth: "var(--icon-stroke, 1.5px)" } as const;

export interface AtlasIconProps {
  name: AtlasIconName;
  /** Rendered edge in px; a `className` size such as `size-[var(--token)]` overrides it. */
  size?: number;
  /** The icon's name when it stands alone, as an SVG `<title>`; without one it is hidden from assistive tech. */
  title?: string;
  className?: string;
}

export function AtlasIcon({ name, size = GLYPH_GRID, title, className }: AtlasIconProps) {
  const glyph: AtlasGlyph = ATLAS_GLYPHS[name];
  return (
    <svg
      viewBox={`0 0 ${GLYPH_GRID} ${GLYPH_GRID}`}
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={PEN_STYLE}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      data-atlas-icon={name}
      className={className}
    >
      {title ? <title>{title}</title> : null}
      {glyph.strokes.map((stroke) => (
        <path key={stroke.d} d={stroke.d} strokeDasharray={stroke.dash} />
      ))}
      {glyph.points.map((point) => (
        <circle key={`${point.cx} ${point.cy}`} cx={point.cx} cy={point.cy} r={point.r} fill="currentColor" stroke="none" />
      ))}
    </svg>
  );
}
