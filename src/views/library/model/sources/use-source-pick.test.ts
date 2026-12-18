import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { SourcePick } from "@/widgets/library-sources-overview";

import { sourceRow } from "@/tests/helpers/library-model-literal";
import { useSourcePick } from "./use-source-pick";

const t = ((key: string, values?: Record<string, string>) => `${key}:${Object.values(values ?? {}).join(",")}`) as never;
const folderPick: SourcePick = { grouping: "folder", keys: ["folder:notes"], name: "notes" };

describe("useSourcePick", () => {
  it("narrows to the picked folder, names it and clears itself", () => {
    const { result } = renderHook(() => useSourcePick({ workVaultScope: "a", t }));
    expect(result.current.sourceGroupFilter).toBeNull();
    act(() => result.current.setSourcePick(folderPick));
    expect(result.current.sourceGroupFilter?.label).toBe("sourcesHome.listFolder:notes");
    expect(result.current.sourceGroupFilter?.includes(sourceRow("sources/notes/a.md"))).toBe(true);
    expect(result.current.sourceGroupFilter?.includes(sourceRow("sources/other/a.md"))).toBe(false);
    act(() => result.current.sourceGroupFilter?.onClear());
    expect(result.current.sourcePick).toBeNull();
  });

  it("drops a pick when the folder changes", () => {
    const { result, rerender } = renderHook(({ scope }) => useSourcePick({ workVaultScope: scope, t }), {
      initialProps: { scope: "a" },
    });
    act(() => result.current.setSourcePick(folderPick));
    expect(result.current.sourcePick).toBe(folderPick);
    rerender({ scope: "b" });
    expect(result.current.sourcePick).toBeNull();
  });
});
