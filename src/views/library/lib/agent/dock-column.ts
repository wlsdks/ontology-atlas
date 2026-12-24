/** From this width the conversation is a column beside the reader; narrower, it covers it. */
export const DOCK_COLUMN_QUERY = "(min-width: 1280px)";

export const isDockColumn = () => typeof window.matchMedia !== "function" || window.matchMedia(DOCK_COLUMN_QUERY).matches;
