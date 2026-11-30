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

/**
 * Destination navigation shortcuts — **the list, the screen, and the help all come
 * from one table.**
 *
 * **What this gate blocks.** Shortcut help in this repository has already lied once.
 * The comment still in `ShortcutSheet`'s map section records it — *"the previous
 * rows described interactions
 * the v2 canvas never implemented — stale carryover from an earlier design that
 * never shipped"*. The sheet was documenting **features that did not exist** (Tab
 * to a neighbour, Shift+click for a path, …), and no check caught it.
 *
 * The cause was that the sheet was a **hand-written list**. So navigation shortcuts
 * now treat the table (`shared/config/destinations.ts`) as the source of truth and
 * the sheet builds its rows from it. This file measures that the wiring is alive.
 *
 * **Why "can it actually be pressed" is not measured here.** Whether pressing the
 * key really changes the screen needs a browser —
 * `tests/e2e/destination-shortcuts.spec.ee.ts` owns that. This contract watches the
 * **table and the wiring**. They are split because e2e is too slow to be worth
 * spending on table mistakes, and a contract alone cannot prove navigation
 * happens.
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
    // The reverse table matches the forward one plus two compatibility aliases: `d` (Docs has no tile;
    // its published shortcut opens Library's Ontology tab) and `c` (MCP; its published `g c` still
    // lands on the Agents tab).
    expect(Object.keys(DESTINATION_BY_KEY).sort()).toEqual([...keys, 'd', DESTINATION_KEY.mcp].sort());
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

describe("the rail, the sheet and the shell read the same table", () => {
  it("MCP is the second tab of Agents and is deliberately absent from the rail", () => {
    expect(DESTINATION_IDS).not.toContain("mcp");
    expect(DESTINATION_ADDRESS.mcp).toEqual({ to: "/$locale/agents/", search: { tab: "mcp" } });
  });

  it("the library inherits the docs drawer and leaves no stale door", () => {
    expect(DESTINATION_IDS).toContain("library");
    const sidebar = read("src/views/docs-vault/ui/sidebar/DocsSidebarBody.tsx");
    expect(sidebar, "the old library navigation row is left inside the merged screen").not.toContain(
      'data-testid="docs-sidebar-library-link"',
    );
  });

  it("the rail does not retype addresses by hand", () => {
    const rail = read("src/widgets/app-nav-rail/ui/AppNavRail.tsx");
    expect(rail, "the rail does not import the table").toContain("DESTINATION_ADDRESS");
    /*
     * A literal address left inside the rail's destination array means two copies. Only
     * the array block is sliced — banning addresses elsewhere in the file (gateway links
     * and so on) would catch the wrong things.
     */
    const block = rail.slice(
      rail.indexOf("const destinations"),
      rail.indexOf("];", rail.indexOf("const destinations")),
    );
    expect(block.length, "could not find the destination array, so this assertion spins idle").toBeGreaterThan(120);
    // A text address (`href: "/x/"`) or a typed one written out (`address: { to: "/$locale/x/" }`).
    const literals = block.match(/(?:href|address):\s*(?:["'][^"']+["']|\{\s*to:)/g) ?? [];
    expect(literals, `literal addresses are left in the rail: ${literals.join(", ")}`).toEqual([]);
  });

  it("the shell wires the hook", () => {
    const shell = read("src/app/providers/AppShell.tsx");
    expect(shell, "the shell does not mount the navigation shortcuts").toContain("useDestinationShortcuts");
  });

  it("the sheet builds its rows from the table, not by hand", () => {
    const sheet = read("src/widgets/shortcut-sheet/ui/ShortcutSheet.tsx");
    expect(sheet, "the sheet does not import the table").toContain("DESTINATION_IDS");
    expect(sheet, "the sheet does not derive its rows from the table").toMatch(
      /DESTINATION_IDS\.map\(/,
    );
    // Are the derived rows actually plugged into the navigation section?
    expect(sheet).toMatch(/rows:\s*\[\s*\.\.\.DESTINATION_ROWS/);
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

  /**
   * Does it collide with a bare letter already in use? The leader grammar makes
   * collisions impossible in principle (`G` then `D` ≠ `D`), but if **the leader
   * itself** is bound as a bare letter, that feature cannot fire.
   */
  it("the leader letter does not collide with any other solo shortcut", () => {
    const SINGLE_KEY_SHORTCUTS = ["d", "f", "?", "/"];
    expect(
      SINGLE_KEY_SHORTCUTS,
      `the leader (${NAV_LEADER_KEY}) is already a letter used on its own`,
    ).not.toContain(NAV_LEADER_KEY);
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
