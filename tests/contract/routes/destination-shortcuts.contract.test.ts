import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DESTINATION_BY_KEY,
  DESTINATION_ADDRESS,
  DESTINATION_IDS,
  DESTINATION_KEY,
  NAV_LEADER_KEY,
  NAV_LEADER_WINDOW_MS,
} from "@/shared/config/destinations";
import { repositoryFiles } from "../../helpers/repository-files";

/**
 * Destination shortcuts: one table (`shared/config/destinations.ts`) gives each destination its
 * letter and address. Pressing them is `src/shared/lib/keyboard/use-destination-shortcuts.test.ts`.
 */

const REPO = process.cwd();
const read = (path: string) => readFileSync(`${REPO}/${path}`, "utf8");

describe("destination shortcuts: the table is canonical", () => {
  it("each destination has one letter and no two collide", () => {
    const keys = DESTINATION_IDS.map((id) => DESTINATION_KEY[id]);
    expect(keys.length, "there are no destinations; if the table is gone this whole test spins idle").toBeGreaterThan(
      3,
    );
    expect(new Set(keys).size, `letters collide: ${keys.join(" ")}`).toBe(keys.length);
    for (const key of keys) {
      expect(key, `${key} must be a single letter`).toMatch(/^[a-z]$/);
    }
    // The reverse table matches the forward one plus three compatibility aliases: `d` (Docs has no tile;
    // its published shortcut opens Library's Ontology tab), `c` (MCP; its published `g c` still
    // lands on the Agents tab) and `q` (Unverified; its `g q` lands on Review's Unverified tab).
    expect(Object.keys(DESTINATION_BY_KEY).sort()).toEqual([...keys, 'd', DESTINATION_KEY.mcp, DESTINATION_KEY.unverified].sort());
    for (const id of DESTINATION_IDS) {
      expect(DESTINATION_BY_KEY[DESTINATION_KEY[id]]).toBe(id);
    }
    expect(keys, 'the Docs compatibility alias must not replace a live destination key').not.toContain('d');
    expect(DESTINATION_BY_KEY.d).toBe('docs');
    expect(DESTINATION_ADDRESS.docs).toEqual({ to: '/$locale/docs/' });
  });

  it("each destination has an address that has the shape of a route", () => {
    for (const id of DESTINATION_IDS) {
      const { to } = DESTINATION_ADDRESS[id];
      expect(to, `${id} has no address`).toBeTruthy();
      // The router's `Link` and `useNavigate` fill `$locale` with the screen's language; a written one would pin it.
      expect(to, `${id}: name the route below \`/$locale\`, not a language`).toMatch(/^\/\$locale\//);
      expect(to, `${id}: must end with a slash (static export convention)`).toMatch(/\/$/);
    }
  });

  it("there is a wait time after the leader key is pressed", () => {
    expect(NAV_LEADER_WINDOW_MS).toBeGreaterThan(300);
    expect(NAV_LEADER_WINDOW_MS).toBeLessThanOrEqual(3000);
  });
});

describe("what the table feeds", () => {
  it("MCP is the second tab of Agents and is deliberately absent from the rail", () => {
    expect(DESTINATION_IDS).not.toContain("mcp");
    expect(DESTINATION_ADDRESS.mcp).toEqual({ to: "/$locale/agents/", search: { tab: "mcp" } });
  });

  it("all locales have wording for every destination", () => {
    for (const locale of ["ko", "en", "ja", "zh"] as const) {
      const messages = JSON.parse(read(`messages/${locale}.json`));
      const rows = messages.searchWidgets?.shortcuts?.rows ?? {};
      for (const id of DESTINATION_IDS) {
        const key = `goTo_${id}`;
        expect(rows[key], `${locale}: wording for ${key} is missing`).toBeTruthy();
      }
    }
  });

  it("each wording carries the name the rail gives that destination", () => {
    for (const locale of ["ko", "en", "ja", "zh"] as const) {
      const messages = JSON.parse(read(`messages/${locale}.json`));
      for (const id of DESTINATION_IDS) {
        const name: string | undefined = messages.navRail?.[id];
        if (!name) continue;
        const wording: string = messages.searchWidgets.shortcuts.rows[`goTo_${id}`];
        expect(wording.toLowerCase(), `${locale}: goTo_${id}`).toContain(name.toLowerCase());
      }
    }
  });

  /** `G` then `D` never meets a bare `D`, but a screen that binds a bare `G` would take the leader itself. */
  it("no screen binds the leader letter on its own", () => {
    const bound = new Map<string, string>();
    for (const file of repositoryFiles(["src"]).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))) {
      if (file === "src/shared/lib/keyboard/use-destination-shortcuts.ts") continue;
      const source = read(file);
      for (const [, body] of source.matchAll(/combo: \{([^}]*)\}/g)) {
        const key = /key: ["'](.)["']/.exec(body)?.[1];
        if (key && !/\bmeta: true/.test(body)) bound.set(key.toLowerCase(), file);
      }
      for (const [, letter] of source.matchAll(/\.code === ["']Key([A-Z])["']/g)) bound.set(letter.toLowerCase(), file);
    }
    expect(bound.size, "found no bare shortcut in the source, so the scan is broken").toBeGreaterThan(4);
    expect(bound.get(NAV_LEADER_KEY), `the leader (${NAV_LEADER_KEY}) is bound on its own`).toBeUndefined();
  });

  it("the rail can scroll when it overflows, since a cap alone cannot stop scaling", () => {
    /*
     * The ceiling of seven only protects the nominal height of the default minimum
     * window; it guarantees nothing under zoom, longer translations, or a smaller
     * effective viewport. Without `overflow` handling there, the lower destinations and
     * the utility layer are **clipped and unreachable** — the same defect the responsive
     * seat measured as "the gear is lost at 200% zoom".
     */
    const rail = read("src/widgets/app-nav-rail/ui/AppNavRail.tsx");
    expect(rail, "the destination nav does not own scrolling").toMatch(
      /<nav[\s\S]*?className="[^"]*min-h-0[^"]*overflow-y-auto[^"]*overscroll-contain[^"]*"/,
    );
    expect(rail, "the utility layer may shrink, so it needs shrink-0 on its own className").toMatch(
      /data-testid="app-nav-rail-utility-tier"[\s\S]{0,240}className="[^"]*shrink-0[^"]*"/,
    );
  });
});
