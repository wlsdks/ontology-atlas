import { afterEach, describe, expect, it } from "vitest";
import { readHexRoom, roomMovesRest } from "./hex-marks";

const room = { x: 100, y: 100, width: 800, height: 600 };

describe("roomMovesRest", () => {
  it("takes the first reading", () => {
    expect(roomMovesRest(null, room)).toBe(true);
  });

  it("keeps the room when every edge moves 12 px or less", () => {
    expect(roomMovesRest(room, { x: 112, y: 88, width: 800, height: 624 })).toBe(false);
  });

  it("moves the room when one edge moves 13 px", () => {
    expect(roomMovesRest(room, { ...room, width: 813 })).toBe(true);
  });
});

function placed<T extends HTMLElement>(element: T, x: number, y: number, width: number, height: number, parent: HTMLElement = document.body): T {
  element.getBoundingClientRect = () => ({ x, y, left: x, top: y, right: x + width, bottom: y + height, width, height, toJSON: () => ({}) });
  parent.append(element);
  return element;
}

describe("readHexRoom", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("lets only a control beside the room push its left edge, not one under its floor", () => {
    const canvas = placed(document.createElement("canvas"), 64, 0, 976, 720);
    placed(document.createElement("div"), 88, 24, 300, 672);
    const hint = placed(document.createElement("div"), 378, 658, 349, 30);
    expect(readHexRoom(canvas, 976, 720)).toEqual({ x: 340, y: 24, width: 564, height: 504 });
    hint.getBoundingClientRect = () => ({ x: 378, y: 300, left: 378, top: 300, right: 727, bottom: 330, width: 349, height: 30, toJSON: () => ({}) });
    expect(readHexRoom(canvas, 976, 720).x).toBe(679);
  });

  it("rests beside the talk, and under a chosen concept's panel", () => {
    const canvas = placed(document.createElement("canvas"), 64, 0, 1376, 800);
    const whole = readHexRoom(canvas, 1376, 800);
    placed(document.createElement("div"), 1080, 60, 340, 700).setAttribute("data-topology-camera-obstacle", "side-panel");
    expect(readHexRoom(canvas, 1376, 800)).toEqual(whole);
    placed(document.createElement("div"), 940, 0, 500, 800).setAttribute("data-topology-camera-obstacle", "room");
    const beside = readHexRoom(canvas, 1376, 800);
    expect(beside.x + beside.width).toBe(940 - 64);
  });

  it("rests the board in the room its glide predicted when the board's own footer outgrows the bottom reserve", () => {
    placed(document.createElement("div"), 412, 24, 1076, 140);
    const glide = placed(document.createElement("canvas"), 64, 0, 1448, 982);
    const predicted = readHexRoom(glide, 1448, 982);
    glide.remove();
    const board = placed(document.createElement("div"), 64, 0, 1448, 982);
    const canvas = placed(document.createElement("canvas"), 64, 0, 1448, 982, board);
    placed(document.createElement("div"), 504, 848, 960, 118, board);
    expect(readHexRoom(canvas, 1448, 982, board)).toEqual(predicted);
  });

  it("rests the board in the room its glide predicted while a chip's tooltip stands at the room's left edge", () => {
    // Measured at 1512 × 982: the INDEX panel ends at 388, and the map-view chip's tooltip opens
    // at 394 on the focus its closing picker hands back, within reach of the room's left edge.
    placed(document.createElement("div"), 88, 24, 300, 934);
    const canvas = placed(document.createElement("canvas"), 64, 0, 1448, 982);
    const predicted = readHexRoom(canvas, 1448, 982);
    const wrapper = placed(document.createElement("div"), 394, 66, 161, 26);
    wrapper.setAttribute("data-radix-popper-content-wrapper", "");
    placed(document.createElement("div"), 394, 66, 161, 26, wrapper).setAttribute("role", "tooltip");
    expect(readHexRoom(canvas, 1448, 982)).toEqual(predicted);
  });
});
