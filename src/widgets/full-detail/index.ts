/** The screen is asked for when a concept is picked, so the map does not load it before its first picture. */
export const loadFullDetail = () => import("./ui/FullDetail");
export type {
  FullDetailNode,
  FullDetailProjectSourceLabels,
  FullDetailProps,
} from "./ui/FullDetail";
export {
  buildFullDetailGroups,
  type FullDetailConnectionRow,
  type FullDetailDomainLink,
  type FullDetailGroups,
  type FullDetailGroupView,
} from "./lib/full-detail-groups";
export { formatFullDetailHandoffChain } from "./lib/full-detail-handoff";
