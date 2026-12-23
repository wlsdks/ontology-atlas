import { describe, expect, it } from "vitest";

import type { HexTile } from "./hex-board-shapes";
import { tileStandingFor } from "./hex-selection";

const pay = { id: "capability:pay", elementIds: ["element:card-form"] } as unknown as HexTile;
const layout = { capabilities: [pay], byId: new Map([[pay.id, pay]]) };

describe("tileStandingFor", () => {
  it("shows a component on the tile of the capability that holds it", () => {
    expect(tileStandingFor(layout, "element:card-form")).toBe("capability:pay");
  });

  it("keeps a concept with its own tile, one no tile shows, and no choice", () => {
    expect(tileStandingFor(layout, "capability:pay")).toBe("capability:pay");
    expect(tileStandingFor(layout, "capability:loose")).toBe("capability:loose");
    expect(tileStandingFor(layout, null)).toBeNull();
    expect(tileStandingFor(null, "element:card-form")).toBe("element:card-form");
  });
});
