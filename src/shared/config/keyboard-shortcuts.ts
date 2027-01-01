import type searchWords from "@/messages/en/searchWidgets.json";

import { DESTINATION_IDS, DESTINATION_KEY, NAV_LEADER_KEY, type RailDestinationId } from "./destinations";

export type ShortcutSurface = "global" | "topology" | "docs" | "work" | "git";

export type ShortcutKey = string | { i18nKey: string };

export interface ShortcutRow {
  keys: ShortcutKey[];
  /** Where the other systems use another key, not the same one under its other name. */
  keysElsewhere?: ShortcutKey[];
  labelKey: string;
  /** The destination the row goes to: listed only while the open folder's rail shows it. */
  destination?: RailDestinationId;
  /** The catalogue `labelKey` is read from when the row's words belong to the surface it opens. */
  labelIn?: "topology.workarounds";
  /** A key only the installed app answers: the website's sheet leaves it out. */
  appOnly?: boolean;
}

export interface ShortcutSection {
  titleKey: string;
  surface: ShortcutSurface;
  /**
   * CSS selector for the control these keys drive; the current-screen tab drops a section whose
   * control is not on screen. The All tab still lists it.
   */
  requiresOnScreen?: string;
  rows: ShortcutRow[];
}

const k = (i18nKey: string): ShortcutKey => ({ i18nKey });

/** Typed by the catalogue, so a destination without its sentence does not compile. */
const goToKey = (id: RailDestinationId): keyof (typeof searchWords)["shortcuts"]["rows"] => `goTo_${id}`;

/**
 * Navigation rows generated from `DESTINATION_KEY`, so the sheet cannot advertise keys that do not
 * exist.
 */
const DESTINATION_ROWS: ShortcutRow[] = DESTINATION_IDS.map((id) => ({
  keys: [NAV_LEADER_KEY.toUpperCase(), DESTINATION_KEY[id].toUpperCase()],
  labelKey: goToKey(id),
  destination: id,
}));

export const SHORTCUT_SECTIONS: readonly ShortcutSection[] = [
  {
    /*
     * Every row here works on every screen that opens this sheet: Cmd+K is one row (Shift
     * accepted), `D` lives in the map section, and the shell answers Cmd+K and `?` elsewhere
     * (`shared/lib/keyboard/shell-key-claims.ts`).
     */
    titleKey: "navigation",
    surface: "global",
    rows: [
      ...DESTINATION_ROWS,
      { keys: ["⌘", "K"], labelKey: "openSearchPalette" },
      { keys: ["⌘", "O"], labelKey: "switchFolder", appOnly: true },
      { keys: ["⌘", "N"], keysElsewhere: ["⌘", "⇧", "N"], labelKey: "newWorktree", appOnly: true },
      { keys: ["⌘", "'"], keysElsewhere: ["⌘", "⇧", "'"], labelKey: "nextWaiting", appOnly: true },
      { keys: ["⌘", ","], labelKey: "openSettings" },
      { keys: ["?"], labelKey: "showShortcuts" },
      { keys: ["Esc"], labelKey: "stepCloseOverlays" },
    ],
  },
  {
    // Lists only what the canvas implements (`use-topology-loop.ts`,
    // `topology-pointer-handlers.ts`): click, drag, wheel zoom and right-click menu. Cmd+K and
    // Escape belong to the Navigation section; `D` is here because only the map binds it.
    titleKey: "topology",
    surface: "topology",
    rows: [
      /*
       * Arrow-key walking, taught here because this sheet is the only keyboard teacher
       * (`tests/e2e/map/map-keyboard-walk.spec.ts`).
       */
      { keys: ["↑", "↓", "←", "→"], labelKey: "walkNeighbors" },
      { keys: [k("click")], labelKey: "clickSelect" },
      { keys: ["↵"], labelKey: "enterZoom" },
      { keys: [k("drag")], labelKey: "dragPan" },
      { keys: [k("scroll")], labelKey: "wheelZoom" },
      { keys: ["+", "−"], labelKey: "keyZoom" },
      { keys: ["0"], labelKey: "keyFit" },
      { keys: [k("rightClick")], labelKey: "rightClickContext" },
      { keys: ["⌘", "J"], labelKey: "toggleTalk", appOnly: true },
      { keys: ["D"], labelKey: "toggleDocsDrawer" },
      { keys: ["N"], labelKey: "addConcept" },
      { keys: ["W"], labelKey: "shortcut", labelIn: "topology.workarounds", appOnly: true },
      { keys: ["⌘", "Z"], labelKey: "undoHandChange" },
    ],
  },
  {
    titleKey: "work",
    surface: "work",
    requiresOnScreen: "[data-work-screen]",
    rows: [
      { keys: ["⌘", "B"], keysElsewhere: ["⌘", "⇧", "B"], labelKey: "toggleTaskList", appOnly: true },
      { keys: ["⌥", "⌘", "B"], keysElsewhere: ["⌘", "⇧", "⌥", "B"], labelKey: "toggleTaskResult", appOnly: true },
      { keys: ["⌘", ";"], keysElsewhere: ["⌘", "⇧", ";"], labelKey: "openTaskResult", appOnly: true },
      { keys: ["←", "→"], labelKey: "stepChangedFiles", appOnly: true },
      { keys: ["Esc"], labelKey: "closeChangedFile", appOnly: true },
    ],
  },
  {
    titleKey: "git",
    surface: "git",
    requiresOnScreen: '[data-testid="git-bar"]',
    rows: [{ keys: ["⌘", "⇧", "B"], labelKey: "newBranch", appOnly: true }],
  },
  {
    titleKey: "searchPalette",
    surface: "global",
    rows: [
      { keys: ["↑", "↓"], labelKey: "moveBetweenResults" },
      { keys: ["↵"], labelKey: "openSelectedResult" },
      { keys: ["Esc"], labelKey: "close" },
    ],
  },
  {
    titleKey: "hubRail",
    surface: "topology",
    // The rail draws only with hub projects and the left panel collapsed or the drawer open, never
    // below `md`.
    requiresOnScreen: '[data-testid="topology-hub-rail"]',
    rows: [
      { keys: ["↑", "↓"], labelKey: "prevHub" },
      { keys: ["Home"], labelKey: "firstHub" },
      { keys: ["End"], labelKey: "lastHub" },
    ],
  },
  {
    titleKey: "docsPalette",
    surface: "docs",
    rows: [
      { keys: ["⌘", "K"], labelKey: "openPaletteSearchCmdTag" },
      { keys: ["⌘", "P"], labelKey: "openPaletteAlias" },
      { keys: ["⌘", "O"], labelKey: "openPaletteAlias" },
      { keys: ["⌘", "⇧", "P"], labelKey: "openCommandMode" },
      { keys: ["/"], labelKey: "openPalette" },
      { keys: [k("queryCommandPrefix")], labelKey: "queryCommandPrefix" },
      { keys: ["#"], labelKey: "queryTagPrefix" },
      { keys: ["Tab"], labelKey: "cyclePaletteMode" },
      { keys: ["↑", "↓", "↵", "Esc"], labelKey: "moveExecuteClose" },
      { keys: [k("scroll")], labelKey: "scrollHeading" },
      { keys: [k("click")], labelKey: "clickToc" },
      { keys: [k("click")], labelKey: "tagFilter" },
    ],
  },
];

export const keysOfRow = (row: ShortcutRow, isApplePlatform: boolean): readonly ShortcutKey[] => (isApplePlatform ? undefined : row.keysElsewhere) ?? row.keys;
