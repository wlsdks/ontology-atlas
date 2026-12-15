import { DOMAIN_HALF_EXTENT_RATIO, type NodeKind, type Point } from "./silhouette";

/** Six points of a regular hexagon, rotated -90°. */
export function hexPoints(cx: number, cy: number, r: number): Point[] {
    const points: Point[] = [];
    for (let i = 0; i < 6; i += 1) {
        const a = ((i * 60 - 90) * Math.PI) / 180;
        points.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
    return points;
}
export function squarePoints(cx: number, cy: number, s: number): Point[] {
    return [
        { x: cx - s, y: cy - s },
        { x: cx + s, y: cy - s },
        { x: cx + s, y: cy + s },
        { x: cx - s, y: cy + s }
    ];
}
/** The allocating reference `bodyPointsScratch` must match: this kind's polygon points at draw radius `r`, null for capability. */
export function bodyPoints(kind: NodeKind, x: number, y: number, r: number): readonly Point[] | null {
    if (kind === "project")
        return hexPoints(x, y, r);
    if (kind === "domain")
        return squarePoints(x, y, r * DOMAIN_HALF_EXTENT_RATIO);
    if (kind === "element")
        return squarePoints(x, y, r * 0.92);
    return null;
}
