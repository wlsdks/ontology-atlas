/** The small scenes in the page's order. The page writes each one's name and line before its picture is fetched. */
export const TILE_NAMES = ['menubar', 'turn', 'account', 'teach', 'chat', 'wiki', 'harness', 'computer', 'projects'] as const;
export type TileName = (typeof TILE_NAMES)[number];
