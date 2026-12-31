import { renderHook } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { expect, it } from "vitest";
import { lineDrawing, useLineDrawing } from "./line-drawing";

it("brings the code that draws lines only once lines are wanted, and keeps it", async () => {
  const { result, rerender } = renderHook(({ isWanted }) => useLineDrawing(isWanted), { initialProps: { isWanted: false } });
  // Time for a load that nobody asked for to land.
  await import("./lines");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect([result.current, lineDrawing()]).toEqual([null, null]);
  rerender({ isWanted: true });
  await waitFor(() => expect(result.current).not.toBeNull());
  expect(lineDrawing()).toBe(result.current);
  rerender({ isWanted: false });
  expect(result.current).not.toBeNull();
});
