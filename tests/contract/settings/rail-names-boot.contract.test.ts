import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

import { buildBootScript } from "../../../src/i18n/boot-script";
import { DEFAULT_RAIL_NAMES, RAIL_NAME_CHOICES, RAIL_NAMES_ATTRIBUTE, RAIL_WIDTH_PX } from "../../../src/shared/lib/preferences/rail-names";

const script = buildBootScript({ htmlLang: { en: "en" }, defaultLocale: "en", storageKey: "locale" });

/** What the boot script plants on `<html>` for a rail choice kept under the store's key. */
function plantedFor(kept: string | null): string | undefined {
  const attributes: Record<string, string> = {};
  vm.runInNewContext(script, {
    document: { documentElement: { lang: "", setAttribute: (name: string, value: string) => (attributes[name] = value) } },
    location: { pathname: "/en/topology/", replace: () => undefined },
    localStorage: { getItem: (key: string) => (key === "atlas.appearance.rail-names" ? kept : null) },
    navigator: { languages: [], language: "" },
    window: { isTauri: true },
  });
  return attributes[RAIL_NAMES_ATTRIBUTE];
}

describe("the rail's width is planted before the first paint", () => {
  it("plants every choice but the default, and nothing for a value it does not know", () => {
    for (const choice of RAIL_NAME_CHOICES) expect(plantedFor(choice), choice).toBe(choice === DEFAULT_RAIL_NAMES ? undefined : choice);
    expect(plantedFor(null)).toBeUndefined();
    expect(plantedFor("wide")).toBeUndefined();
  });

  it("draws the rail as wide as the arithmetic beside it takes it to be", () => {
    const width = (file: string, selector: string) => {
      const css = readFileSync(file, "utf8");
      return Number(/--app-nav-rail-width:\s*calc\((\d+)px/.exec(css.slice(css.indexOf(selector)))?.[1]);
    };
    expect(width("app/styles/base-root-alpha.css", ":root")).toBe(RAIL_WIDTH_PX.icons);
    expect(width("app/styles/base-responsive.css", `html[${RAIL_NAMES_ATTRIBUTE}="names"]`)).toBe(RAIL_WIDTH_PX.names);
  });
});
