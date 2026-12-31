import { describe, expect, it } from "vitest";
import { nextLineSet, type MapLensLine } from "./line-set";
import { disc, sceneOf } from "./lines.fixture";
import { paintLines, type LinePaintTokens } from "./paint-lines";
import { planLines } from "./plan-lines";

const WARNING = "#f4b731";
const TOKENS: LinePaintTokens = { warning: WARNING, ground: "#0b0c12", namePx: 11.5, outlinePx: 1.5, tagRadiusPx: 4, fontFamily: "Inter" };

/** Every stroke, fill and word in order, with what the canvas was set to. */
function drawn(lines: MapLensLine[], chosen: MapLensLine | null = null) {
  const discs = new Map(["a", "b", "c", "d"].map((id, k) => [id, disc(id, 200 + k * 250, 300)]));
  const set = nextLineSet(null, lines, chosen, { now: 0, wake: () => {} });
  const plan = planLines({ set, scene: sceneOf([...discs.values()]), stands: discs, isSettled: true, isMoving: false, ramp: 1, pointed: null, restInk: 0.66, nameGapPx: 6, now: 9, reducedMotion: true });
  const acts: { act: string; style: string; width: number; dash: number[]; cut: boolean }[] = [];
  let [dash, cut]: [number[], boolean] = [[], false];
  const cuts: boolean[] = [];
  const canvas: Record<string, unknown> = {
    lineWidth: 1, strokeStyle: "", fillStyle: "",
    save: () => cuts.push(cut), restore: () => { cut = cuts.pop()!; }, setLineDash: (next: number[]) => { dash = next; },
    stroke: () => acts.push({ act: "stroke", style: String(canvas.strokeStyle), width: Number(canvas.lineWidth), dash, cut }),
    fill: () => acts.push({ act: "fill", style: String(canvas.fillStyle), width: 0, dash, cut }),
    fillText: (text: string) => acts.push({ act: text, style: String(canvas.fillStyle), width: 0, dash, cut }),
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, quadraticCurveTo() {}, roundRect() {},
  };
  paintLines(canvas as unknown as CanvasRenderingContext2D, plan, TOKENS, () => { cut = true; });
  return acts;
}

describe("painting a lens's lines", () => {
  const lines: MapLensLine[] = [{ from: "a", to: "b", number: 1 }, { from: "b", to: "c", number: 2 }, { from: "c", to: "d", number: null }];

  it("draws every line, then every arrowhead, then every number, the first line over the weaker ones", () => {
    const acts = drawn(lines);
    // Three lines on their casings, the open head and two filled ones, then band, tag, outline and figure.
    expect(acts.map(({ act }) => act)).toEqual([
      ...Array.from({ length: 6 }, () => "stroke"), "stroke", "fill", "fill", "fill", "fill", "stroke", "2", "fill", "fill", "stroke", "1",
    ]);
    expect(acts.slice(0, 6).map(({ width }) => width)).toEqual([5.25, 1.25, 6, 2, 6, 2]);
  });

  it("cuts lines and heads out behind the names, and never a number", () => {
    const acts = drawn(lines);
    expect(acts.slice(0, 9).every(({ cut }) => cut)).toBe(true);
    expect(acts.slice(9).some(({ cut }) => cut)).toBe(false);
  });

  it("dashes a line to a folder, on no casing", () => {
    const [stub, ...rest] = drawn([{ from: "a", to: null, number: 1 }]);
    expect(stub).toMatchObject({ act: "stroke", width: 2, dash: [4, 4] });
    expect(rest.every(({ dash }) => dash.length === 0)).toBe(true);
  });

  it("turns a chosen number's figure to the ground on the full ink", () => {
    const acts = drawn(lines, lines[0]);
    const [tag, , figure] = acts.slice(-3);
    const plain = drawn(lines).slice(-3);
    expect(tag!.style).toBe(plain[2]!.style);
    expect(figure!.style).toBe(plain[0]!.style);
  });
});
