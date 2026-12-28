import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  useAgentActivityStatusEnabled,
  useAgentNotificationsEnabled,
  useMutedAgentNotificationKinds,
  writeAgentActivityStatus,
  writeAgentNotificationsEnabled,
  writeMutedAgentNotificationKinds,
} from "./agent-activity-preferences";
import {
  useCanvasBackground,
  useFrameMeter,
  writeCanvasBackground,
  writeFrameMeter,
} from "./canvas-appearance-preferences";
import { planUsePreference } from "./plan-use-preference";
import {
  useFilePulseEnabled,
  useLoadReadEnabled,
  useSessionListReadEnabled,
  useSessionNamesEnabled,
  writeFilePulseRead,
  writeLoadRead,
  writeSessionListRead,
  writeSessionNamesRead,
} from "./work-status-preferences";
import { readAgentDefaults, writeConversationRuntimeDefault } from "./agent-default-preferences";
import { chooseCompileBrain, readCompileBrain } from "./compile-brain-preference";
import {
  useLibraryIndexSegment,
  useWikiWriteMode,
  writeLibraryGuideSeen,
  writeLibraryIndexSegment,
  writeWikiWriteMode,
} from "./library-preferences";
import {
  useMapDragSpeed,
  useMapZoomSpeed,
  writeMapDragSpeed,
  writeMapZoomSpeed,
} from "./map-navigation-speed-preferences";
import {
  useHexBoard,
  useHexRelief,
  writeHexRelief,
  writeMapView,
} from "./map-view-preferences";
import { useRailNames, writeRailNames } from "./rail-names";
import {
  terminalCopyOnSelect,
  terminalCursor,
  terminalCursorBlinks,
  terminalFont,
  terminalLineSpacing,
  terminalScrollback,
  terminalTextSize,
  terminalTheme,
} from "./terminal-preferences";
import { walkedPathPreference } from "./walked-path-preference";

interface StoredPreference {
  /** The product's name for the preference, shown when a row fails. */
  name: string;
  /** The exact localStorage key; renaming it silently drops every saved choice. */
  key: string;
  /** What the preference reads back as when nothing is stored. */
  defaultValue: unknown;
  /** A non-default raw value a person may already have saved under `key`. */
  savedRaw: string;
  /** What the preference reads back as once `savedRaw` is stored. */
  savedValue: unknown;
  read: () => unknown;
  /** Stores a value through the writer; absent for a key that is only read. */
  write?: () => void;
  /** The raw string `write` must leave under `key`. */
  writtenRaw?: string;
}

const readHook =
  <Value>(use: () => Value) =>
  () =>
    renderHook(use).result.current;

const readMutedKinds = () => [...renderHook(() => useMutedAgentNotificationKinds()).result.current];

const storedPreferences: StoredPreference[] = [
  {
    name: "canvas background",
    key: "ontology-atlas:canvas-background:v1",
    defaultValue: "dot",
    savedRaw: "web",
    savedValue: "web",
    read: readHook(useCanvasBackground),
    write: () => writeCanvasBackground("depth"),
    writtenRaw: "depth",
  },
  {
    name: "frame meter",
    key: "atlas.appearance.frameMeter",
    defaultValue: false,
    savedRaw: "on",
    savedValue: true,
    read: readHook(useFrameMeter),
    write: () => writeFrameMeter(true),
    writtenRaw: "on",
  },
  {
    name: "map drag speed",
    key: "atlas.appearance.map-drag-speed",
    defaultValue: 1,
    savedRaw: "1.5",
    savedValue: 1.5,
    read: readHook(useMapDragSpeed),
    write: () => writeMapDragSpeed(0.75),
    writtenRaw: "0.75",
  },
  {
    name: "map zoom speed",
    key: "atlas.appearance.map-zoom-speed",
    defaultValue: 1,
    savedRaw: "0.5",
    savedValue: 0.5,
    read: readHook(useMapZoomSpeed),
    write: () => writeMapZoomSpeed(2),
    writtenRaw: "2",
  },
  {
    name: "hex board view",
    key: "atlas.appearance.hex-board",
    defaultValue: false,
    savedRaw: "on",
    savedValue: true,
    read: readHook(useHexBoard),
    write: () => writeMapView("hex"),
    writtenRaw: "on",
  },
  {
    name: "hex board relief",
    key: "atlas.appearance.hex-relief",
    defaultValue: false,
    savedRaw: "on",
    savedValue: true,
    read: readHook(useHexRelief),
    write: () => writeHexRelief(true),
    writtenRaw: "on",
  },
  {
    name: "agent activity status",
    key: "atlas.agentActivity.status",
    defaultValue: true,
    savedRaw: "off",
    savedValue: false,
    read: readHook(useAgentActivityStatusEnabled),
    write: () => writeAgentActivityStatus(false),
    writtenRaw: "off",
  },
  {
    name: "session list read",
    key: "atlas.workStatus.sessionListRead",
    defaultValue: true,
    savedRaw: "off",
    savedValue: false,
    read: readHook(useSessionListReadEnabled),
    write: () => writeSessionListRead(false),
    writtenRaw: "off",
  },
  {
    name: "session names read",
    key: "atlas.workStatus.sessionNames",
    defaultValue: true,
    savedRaw: "off",
    savedValue: false,
    read: readHook(useSessionNamesEnabled),
    write: () => writeSessionNamesRead(false),
    writtenRaw: "off",
  },
  {
    name: "file pulse read",
    key: "atlas.workStatus.filePulse",
    defaultValue: true,
    savedRaw: "off",
    savedValue: false,
    read: readHook(useFilePulseEnabled),
    write: () => writeFilePulseRead(false),
    writtenRaw: "off",
  },
  {
    name: "load read",
    key: "atlas.workStatus.loadRead",
    defaultValue: true,
    savedRaw: "off",
    savedValue: false,
    read: readHook(useLoadReadEnabled),
    write: () => writeLoadRead(false),
    writtenRaw: "off",
  },
  {
    name: "plan use in the menu bar",
    key: "atlas.menuBar.planUse",
    defaultValue: true,
    savedRaw: "off",
    savedValue: false,
    read: readHook(planUsePreference.use),
    write: () => planUsePreference.write(false),
    writtenRaw: "off",
  },
  {
    name: "compile brain",
    key: "ontology-atlas:compile-brain",
    defaultValue: "agent",
    savedRaw: "local",
    savedValue: "local",
    read: readCompileBrain,
    write: () => chooseCompileBrain("local"),
    writtenRaw: "local",
  },
  {
    name: "agent defaults",
    key: "ontology-atlas:agent-defaults:v1",
    defaultValue: { conversation: { runtime: "automatic", model: "automatic" } },
    // An earlier version also kept the tool automations ran on.
    savedRaw: '{"conversation":{"runtime":"codex","model":"automatic"},"automations":{"runtime":"claude"}}',
    savedValue: { conversation: { runtime: "codex", model: "automatic" } },
    read: readAgentDefaults,
    write: () => writeConversationRuntimeDefault("claude"),
    writtenRaw: '{"conversation":{"runtime":"claude","model":"automatic"}}',
  },
  {
    name: "agent notifications",
    key: "atlas.agentActivity.notifications",
    defaultValue: true,
    savedRaw: "off",
    savedValue: false,
    read: readHook(useAgentNotificationsEnabled),
    write: () => writeAgentNotificationsEnabled(false),
    writtenRaw: "off",
  },
  {
    name: "muted agent notification kinds",
    key: "atlas.agentActivity.kinds",
    defaultValue: [],
    savedRaw: '["write","edit"]',
    savedValue: ["write", "edit"],
    read: readMutedKinds,
    write: () => writeMutedAgentNotificationKinds(new Set(["write", "edit"])),
    writtenRaw: '["edit","write"]',
  },
  {
    name: "names on the left rail",
    key: "atlas.appearance.rail-names",
    defaultValue: "icons",
    savedRaw: "names",
    savedValue: "names",
    read: readHook(useRailNames),
    write: () => writeRailNames("names"),
    writtenRaw: "names",
  },
  {
    name: "walked path",
    key: "ontology-atlas:walked-path:v1",
    defaultValue: true,
    savedRaw: "off",
    savedValue: false,
    read: readHook(walkedPathPreference.use),
    write: () => walkedPathPreference.write(false),
    writtenRaw: "off",
  },
  {
    name: "terminal theme",
    key: "ontology-atlas:terminal-theme:v1",
    defaultValue: "graphite",
    savedRaw: "pine",
    savedValue: "pine",
    read: readHook(terminalTheme.use),
    write: () => terminalTheme.write("fog"),
    writtenRaw: "fog",
  },
  {
    name: "terminal font",
    key: "ontology-atlas:terminal-font:v1",
    defaultValue: "d2coding",
    savedRaw: "menlo",
    savedValue: "menlo",
    read: readHook(terminalFont.use),
    write: () => terminalFont.write("jetbrains-mono"),
    writtenRaw: "jetbrains-mono",
  },
  {
    name: "terminal text size",
    key: "ontology-atlas:terminal-text-size:v1",
    defaultValue: 14,
    savedRaw: "28",
    savedValue: 28,
    read: readHook(terminalTextSize.use),
    write: () => terminalTextSize.write(9),
    writtenRaw: "9",
  },
  {
    name: "copy on select",
    key: "ontology-atlas:terminal-copy-on-select:v1",
    defaultValue: false,
    savedRaw: "on",
    savedValue: true,
    read: readHook(terminalCopyOnSelect.use),
    write: () => terminalCopyOnSelect.write(true),
    writtenRaw: "on",
  },
  {
    name: "terminal line spacing",
    key: "ontology-atlas:terminal-line-spacing:v1",
    defaultValue: "normal",
    savedRaw: "tight",
    savedValue: "tight",
    read: readHook(terminalLineSpacing.use),
    write: () => terminalLineSpacing.write("wide"),
    writtenRaw: "wide",
  },
  {
    name: "terminal cursor",
    key: "ontology-atlas:terminal-cursor:v1",
    defaultValue: "block",
    savedRaw: "bar",
    savedValue: "bar",
    read: readHook(terminalCursor.use),
    write: () => terminalCursor.write("underline"),
    writtenRaw: "underline",
  },
  {
    name: "terminal cursor blinking",
    key: "ontology-atlas:terminal-cursor-blinks:v1",
    defaultValue: false,
    savedRaw: "on",
    savedValue: true,
    read: readHook(terminalCursorBlinks.use),
    write: () => terminalCursorBlinks.write(true),
    writtenRaw: "on",
  },
  {
    name: "terminal scrollback",
    key: "ontology-atlas:terminal-scrollback:v1",
    defaultValue: 5000,
    savedRaw: "20000",
    savedValue: 20_000,
    read: readHook(terminalScrollback.use),
    write: () => terminalScrollback.write(1000),
    writtenRaw: "1000",
  },
  {
    name: "library index segment",
    key: "atlas.library.index-segment",
    defaultValue: null,
    savedRaw: "sources",
    savedValue: "sources",
    read: readHook(useLibraryIndexSegment),
    write: () => writeLibraryIndexSegment("sources"),
    writtenRaw: "sources",
  },
  {
    name: "wiki write mode",
    key: "library.wikiWriteMode",
    defaultValue: "auto",
    savedRaw: "ask",
    savedValue: "ask",
    read: readHook(useWikiWriteMode),
    write: () => writeWikiWriteMode("ask"),
    writtenRaw: "ask",
  },
  {
    name: "library guide seen",
    key: "atlas.library.guide-seen",
    defaultValue: false,
    savedRaw: "on",
    savedValue: true,
    read: () => window.localStorage.getItem("atlas.library.guide-seen") === "on",
    write: () => writeLibraryGuideSeen(true),
    writtenRaw: "on",
  },
];

const writable = storedPreferences.filter((preference) => preference.write);

describe("stored appearance, agent, workshop and library preferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    window.localStorage.clear();
  });

  it("lists each storage key once", () => {
    const keys = storedPreferences.map((preference) => preference.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each(storedPreferences)("$name reads its default when nothing is stored", (preference) => {
    expect(preference.read()).toEqual(preference.defaultValue);
  });

  it.each(storedPreferences)("$name loads a value saved under $key", (preference) => {
    window.localStorage.setItem(preference.key, preference.savedRaw);
    expect(preference.read()).toEqual(preference.savedValue);
  });

  it.each(writable)("$name writes its string to $key", (preference) => {
    preference.write?.();
    expect(
      window.localStorage.getItem(preference.key),
      "[R-CFG-9] a stored key keeps its name and form: a rename loses every saved choice",
    ).toBe(preference.writtenRaw);
  });
});
