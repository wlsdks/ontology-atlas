/** The screen is asked for when a concept is picked, so the map does not load it before its first picture. */
export const loadFullDetail = () => import("./ui/FullDetail");
export { buildFullDetailGroups, type FullDetailGroups } from "./lib/full-detail-groups";
