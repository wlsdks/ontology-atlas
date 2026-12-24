import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeMapView } from "@/shared/lib/preferences/map-view-preferences";
import type { HomeMapView } from "./url-state";
import { decideMapViewSync, useMapViewSync } from "./use-map-view-sync";

afterEach(() => writeMapView("flat"));

describe("map view address sync", () => {
  it("writes the address when the reader picks a view, and not when it already says so", () => {
    expect(decideMapViewSync("stored-changed", "hex", null)).toEqual({ adopt: null, write: "hex" });
    expect(decideMapViewSync("stored-changed", null, "hex")).toEqual({ adopt: null, write: null });
    expect(decideMapViewSync("stored-changed", "hex", "hex")).toEqual({ adopt: null, write: undefined });
  });

  it("adopts an address that names a view, on arrival or later", () => {
    expect(decideMapViewSync("arrival", null, "hex")).toEqual({ adopt: "hex", write: undefined });
    expect(decideMapViewSync("address-changed", "neural", "hex")).toEqual({ adopt: "hex", write: undefined });
  });

  it("writes a stored view once on arrival", () => {
    expect(decideMapViewSync("arrival", "hex", null)).toEqual({ adopt: null, write: "hex" });
  });

  it("writes nothing on arrival when Flat is stored and the address names no view it knows", () => {
    expect(decideMapViewSync("arrival", null, null)).toEqual({ adopt: null, write: undefined });
  });

  it("never answers another writer's bare address with a write", () => {
    writeMapView("hex");
    const setRouteState = vi.fn();
    const { rerender } = renderHook(({ address }: { address: HomeMapView | null }) => useMapViewSync(address, setRouteState), {
      initialProps: { address: "hex" },
    });
    rerender({ address: null });
    expect(setRouteState).not.toHaveBeenCalled();
  });
});
