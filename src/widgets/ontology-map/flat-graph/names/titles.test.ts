import { createTranslator } from "use-intl";
import { describe, expect, it } from "vitest";

import en from "../../../../../messages/en.json";
import { buildDialModel } from "../../dial/dial-model";
import type { DialLabels, DialModel } from "../../dial/dial-shapes";
import { readContainmentTree, rollDirectedDomainFlows, rollDomainDependencies, rollRelatesDomainPairs, type TreeInputEdge, type TreeInputNode } from "../../model/containment-tree";
import type { FlatGraphPaintTokens } from "../flat-graph-shapes";
import { blockAbove, domainBlock, reachText, tabularPieces, titleMayRise, type DomainBlockInput } from "./titles";
import type { NameInput, PlacedName } from "./placed-name";

describe("tabularPieces", () => {
  const measure = (text: string) => (text === "1" ? 3 : text.length * 6);

  it("centres each digit in a cell as wide as the widest digit and keeps other runs whole", () => {
    expect(tabularPieces("ab 12", "font", measure)).toEqual({
      pieces: [{ text: "ab ", dx: 0 }, { text: "1", dx: 19.5 }, { text: "2", dx: 24 }],
      width: 30,
    });
  });
});

describe("blockAbove", () => {
  const name = (dy: number, minY: number, maxY: number): PlacedName => ({
    id: "domain:a", role: "domain", text: "A", font: "", dx: 0, dy, align: "center", box: { minX: -5, maxX: 5, minY, maxY },
  });

  it("mirrors a title block about its disc, keeping its lines in order", () => {
    const above = blockAbove([name(20, 10, 30), name(40, 32, 48)]);
    expect(above.map((n) => n.dy)).toEqual([-38, -18]);
    expect(above.map((n) => [n.box.minY, n.box.maxY])).toEqual([[-48, -28], [-26, -10]]);
  });
});

describe("titleMayRise", () => {
  const input = (focusId: string | null, named: string[]) =>
    ({ focusId, named: new Set(named), model: { domainById: new Map([["domain:focus", {}], ["domain:far", {}]]) } }) as unknown as Pick<NameInput, "model" | "focusId" | "named">;

  it("lets a named domain at the far end of a focused domain's lines take the side above", () => {
    expect(titleMayRise(input("domain:focus", ["domain:far"]), "domain:far")).toBe(true);
  });

  it("keeps the focused domain, an unnamed one and any view without a domain focus below", () => {
    expect(titleMayRise(input("domain:focus", ["domain:focus"]), "domain:focus")).toBe(false);
    expect(titleMayRise(input("domain:focus", []), "domain:far")).toBe(false);
    expect(titleMayRise(input(null, ["domain:far"]), "domain:far")).toBe(false);
    expect(titleMayRise(input("capability:x", ["domain:far"]), "domain:far")).toBe(false);
  });
});

describe("a domain's resting caption", () => {
  const t = createTranslator({ locale: "en", messages: en, namespace: "mapDial" });
  const labels: DialLabels = {
    units: (capabilities, elements) => t("units", { capabilities, elements }), stale: (count) => t("stale", { count }),
    orphans: () => "", more: () => "", ring: () => "", reading: () => "", settling: () => "", linksShown: () => "",
    reachNeeds: (count) => t("reachNeeds", { count }), reachNeededBy: (count) => t("reachNeededBy", { count }), reachNone: () => t("reachNone"),
  };
  const tokens = { domainNamePx: 19, nameGapPx: 6, namePadPx: 3, captionPx: 11, captionGapPx: 4 } as FlatGraphPaintTokens;
  const domains = ["meaning", "agent", "code", "workbench"];

  /** Four domains of one capability each, with `depends_on` between the named pairs of domains. */
  function modelOf(depends: readonly [string, string][]): DialModel {
    const nodes: TreeInputNode[] = [
      { id: "p", label: "P", kind: "project" },
      ...domains.flatMap((d): TreeInputNode[] => [{ id: `d/${d}`, label: d, kind: "domain" }, { id: `c/${d}`, label: d, kind: "capability" }]),
    ];
    const edges: TreeInputEdge[] = [
      ...domains.flatMap((d): TreeInputEdge[] => [
        { source: "p", target: `d/${d}`, kind: "contains", relationType: "contains" },
        { source: `d/${d}`, target: `c/${d}`, kind: "contains", relationType: "contains" },
      ]),
      ...depends.map(([from, to]): TreeInputEdge => ({ source: `c/${from}`, target: `c/${to}`, kind: "depends", relationType: "depends_on" })),
    ];
    const tree = readContainmentTree(nodes, edges);
    const dependencies = rollDomainDependencies(tree, edges);
    return buildDialModel({ tree, dependencies, flows: rollDirectedDomainFlows(dependencies, rollRelatesDomainPairs(tree, edges)) });
  }

  const input = (model: DialModel, stale: ReadonlyMap<string, number> | null = null): DomainBlockInput => ({
    model, tokens, labels, measureText: (text) => text.length * 6, fontFamily: "sans-serif", staleByDomain: stale, discRadius: () => 8,
  });
  const caption = (block: readonly PlacedName[]) => block.filter((n) => n.role !== "domain").map((n) => [n.role, n.text]);
  const leaning = modelOf([["meaning", "code"], ["agent", "meaning"], ["code", "meaning"], ["workbench", "meaning"], ["workbench", "meaning"]]);

  it("names the partner domains it depends on and is used by, not its members", () => {
    expect(caption(domainBlock(input(leaning), "d/meaning"))).toEqual([["units", "Depends on 1 · Used by 3"]]);
    expect(caption(domainBlock(input(leaning), "d/workbench")), "a side with no partner is left out").toEqual([["units", "Depends on 1"]]);
  });

  it("keeps the same words when the domain is selected, as its reach line", () => {
    const line = reachText(labels, { needs: 1, neededBy: 3 });
    expect(caption(domainBlock(input(leaning), "d/meaning", line))).toEqual([["reach", "Depends on 1 · Used by 3"]]);
  });

  it("puts a stale count after the reach, and only the stale count where captions rest", () => {
    const stale = new Map([["d/meaning", 2]]);
    expect(caption(domainBlock(input(leaning, stale), "d/meaning"))).toEqual([["units", "Depends on 1 · Used by 3 · 2 stale"]]);
    expect(caption(domainBlock(input(leaning, stale), "d/meaning", null, true))).toEqual([["units", "2 stale"]]);
    expect(caption(domainBlock(input(leaning), "d/meaning", null, true))).toEqual([]);
  });

  it("says a domain with no dependency either way has none, in a folder with no dependency at all", () => {
    const none = modelOf([]);
    for (const d of domains) expect(caption(domainBlock(input(none), `d/${d}`)), d).toEqual([["units", "No dependency with another domain"]]);
  });
});
