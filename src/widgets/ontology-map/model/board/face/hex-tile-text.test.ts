import { describe, expect, it } from "vitest";
import { layOutHexBoard } from "../../../../../../tests/helpers/view-layouts";
import type { HexBoardLayout } from "../hex-board-shapes";
import { dogfoodGraph, syntheticGraph } from "../hex-graphs.fixture";
import { fitHexRadius, HEX_BAND_NAMES } from "./hex-bands";
import { hexLineSpills, hexTileLines, HEX_TYPE, middleTruncate, minNamesRadius, type HexTextRole } from "./hex-tile-text";

function measure(text: string, role: HexTextRole): number {
  const px = HEX_TYPE[role === "capabilityStrong" ? "capability" : role];
  let w = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (role === "mono") w += px * 0.61;
    else if (code >= 0x1100) w += px * 0.95;
    else if (ch === " ") w += px * 0.3;
    else if (/[A-Z0-9]/.test(ch)) w += px * 0.64;
    else w += px * 0.56;
  }
  return w;
}

describe("hex board labels", () => {
  const extrasFor = (layout: HexBoardLayout) => (t: HexBoardLayout["tiles"][number]) =>
    t.kind === "domain"
      ? (() => {
          const region = layout.regions.find((r) => r.domainId === t.id)!;
          return { meta: `역량 ${region.capabilityIds.length} · 요소 ${region.elementCount}`, stale: "◐ 낡음 9" };
        })()
      : t.kind === "project"
        ? { meta: "999 문서" }
        : {};

  for (const [name, graph, room] of [
    ["dogfood", dogfoodGraph(), { width: 1330, height: 820 }],
    ["33 capabilities", syntheticGraph(33, 4), { width: 1330, height: 820 }],
    ["50 capabilities", syntheticGraph(50, 5), { width: 1330, height: 820 }],
    ["300 capabilities", syntheticGraph(300, 18), { width: 1330, height: 820 }],
  ] as const) {
    it(`${name}: every name fits its face from the names band up, and no two tiles' text overlap`, () => {
      const layout = layOutHexBoard(graph.nodes, graph.edges, { aspect: room.width / room.height }).layout;
      // The band floor is set by names alone; a title tile adds its counts only when they fit.
      const from = minNamesRadius(layout, measure);
      const linesAt = (t: HexBoardLayout["tiles"][number], R: number) => {
        const full = hexTileLines(t, R, measure, extrasFor(layout)(t));
        return hexLineSpills(full, R, measure).length === 0 ? full : hexTileLines(t, R, measure);
      };
      expect(from, "some name never fits").not.toBeNull();
      expect(from!).toBeGreaterThanOrEqual(HEX_BAND_NAMES);
      for (const R of [from!, from! + 7, 96]) {
        if (R > 96) continue;
        const boxes: { id: string; x0: number; y0: number; x1: number; y1: number }[] = [];
        for (const t of layout.tiles) {
          const lines = linesAt(t, R);
          expect(hexLineSpills(lines, R, measure), `${t.id} at R=${R}`).toEqual([]);
          for (const l of lines) {
            const w = measure(l.text, l.role);
            const size = HEX_TYPE[l.role === "capabilityStrong" ? "capability" : l.role];
            boxes.push({ id: t.id, x0: t.x * R - w / 2, x1: t.x * R + w / 2, y0: t.y * R + l.dy - size * 0.85, y1: t.y * R + l.dy + size * 0.22 });
          }
        }
        const hits: string[] = [];
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i]!;
            const b = boxes[j]!;
            if (a.id === b.id) continue;
            if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) hits.push(`${a.id} × ${b.id}`);
          }
        expect(hits, `R=${R}`).toEqual([]);
      }
      if (name === "33 capabilities") {
        // At 1512 px a map of this size opens with names on and every title carries its counts.
        const R = fitHexRadius(layout.bounds, room);
        expect(R).toBeGreaterThanOrEqual(from!);
        for (const d of layout.domains) expect(hexLineSpills(hexTileLines(d, R, measure, extrasFor(layout)(d)), R, measure), d.id).toEqual([]);
      }
    });
  }

  it("writes a region's bare name one step smaller where its own size spills, and whole", () => {
    const domain = { kind: "domain", name: "에이전트 접근" } as const;
    const sizes = Array.from({ length: 30 }, (_, i) => 30 + i).map((R) => ({ R, lines: hexTileLines(domain, R, measure) }));
    const smaller = sizes.filter(({ lines }) => lines[0]!.role === "capabilityStrong");
    expect(smaller.length).toBeGreaterThan(0);
    for (const { R, lines } of smaller) {
      expect(hexLineSpills(lines, R, measure)).toEqual([]);
      expect(lines.map((line) => line.text).join(" ")).toBe(domain.name);
    }
    expect(sizes.at(-1)!.lines[0]!.role).toBe("domain");
  });

  it("sets a region's name of three lines or more one line under the other, its counts last", () => {
    const names = ["사람이 쓰는 화면", "지도의 내용과 규칙", "Screens people use", "What the map holds, and its rules"];
    for (const kind of ["domain", "project"] as const) {
      for (const name of names) {
        for (const extras of [{}, { meta: "4 · 12", stale: "3" }]) {
          for (let R = 30; R <= 96; R += 1) {
            const lines = hexTileLines({ kind, name }, R, measure, extras);
            const size = (i: number) => HEX_TYPE[lines[i]!.role === "capabilityStrong" ? "capability" : lines[i]!.role];
            for (let i = 1; i < lines.length; i += 1) {
              const gap = lines[i]!.dy - size(i) * 0.78 - (lines[i - 1]!.dy + size(i - 1) * 0.22);
              expect(gap, `${kind} "${name}" at R=${R}, line ${i + 1}`).toBeGreaterThanOrEqual(-0.1);
            }
          }
        }
      }
    }
  });

  it("truncates a file name in the middle, keeping its extension", () => {
    const t = middleTruncate("server/registry-inventory.mjs", 80, (s) => s.length * 6.7);
    expect(t.endsWith(".mjs")).toBe(true);
    expect(t).toContain("…");
  });
});
