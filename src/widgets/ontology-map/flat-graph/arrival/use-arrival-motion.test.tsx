import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { useArrivalMotion } from "./use-arrival-motion";

it("draws nothing of one folder's last save on the next folder's map", () => {
  const requestFrame = () => {};
  const { result, rerender } = renderHook(({ folder }) => useArrivalMotion(folder, requestFrame), { initialProps: { folder: "one" } });
  const save = () => result.current.arrive({
    born: [{ id: "c", owner: "d" }], related: [{ key: "r", from: "a", to: "b" }], removed: [{ id: "x", x: 0, y: 0, r: 8, name: [] }], unrelated: [{ key: "u", from: "a", to: "b" }],
  }, performance.now());
  save();
  rerender({ folder: "one" });
  expect(result.current.outlineFrames(), "another save of the same folder leaves it standing").toHaveLength(1);

  rerender({ folder: "two" });
  expect(result.current.showing()).toBeNull();
  expect(result.current.light()).toBeNull();
  save();
  expect(result.current.outlineFrames(), "the next folder's own saves still show").toHaveLength(1);
});
