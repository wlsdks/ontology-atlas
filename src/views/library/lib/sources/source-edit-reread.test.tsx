import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useCitedPassage } from "./use-cited-passage";
import { useSourceOutline } from "./use-source-outline";

/** A folder update keeps an edited file's handle, so only its listed time says it changed. */
function editableFile() {
  const file = { text: "# First\n\nold line" };
  const handle = { getFile: async () => new File([file.text], "notes.md") } as unknown as FileSystemFileHandle;
  return { file, handle };
}

describe("a source edited while its pane is open", () => {
  it("has its structure read again", async () => {
    const { file, handle } = editableFile();
    const { result, rerender } = renderHook(
      ({ mtime }) => useSourceOutline({ path: "sources/notes.md", handle, mtime, enabled: true }),
      { initialProps: { mtime: 1 } },
    );
    await waitFor(() => expect(result.current?.outline?.headings[0]?.title).toBe("First"));
    file.text = "# Second\n\nnew line";
    rerender({ mtime: 2 });
    await waitFor(() => expect(result.current?.outline?.headings[0]?.title).toBe("Second"));
  });

  it("has its cited passage read again", async () => {
    const { file, handle } = editableFile();
    const citation = { path: "sources/notes.md", anchor: "l3" };
    const { result, rerender } = renderHook(
      ({ mtime }) => useCitedPassage({ citation, handle, mtime, enabled: true }),
      { initialProps: { mtime: 1 } },
    );
    await waitFor(() => expect(JSON.stringify(result.current?.passage)).toContain("old line"));
    file.text = "# Second\n\nnew line";
    rerender({ mtime: 2 });
    await waitFor(() => expect(JSON.stringify(result.current?.passage)).toContain("new line"));
  });
});
