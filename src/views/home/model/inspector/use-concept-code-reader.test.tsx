import { act, fireEvent, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useScreenEscape } from "@/shared/lib/overlays/escape-layers";
import { useCodeReaderEscape, useConceptCodeReader } from "./use-concept-code-reader";

const ENTRY = { path: "src/pay.ts", ranges: [] };
vi.mock("@/features/vault-ontology", () => ({ useFolderAnswer: (question: string | null) => (question === null ? null : ENTRY) }));
vi.mock("@/widgets/code-reader", () => ({ useCodeReader: () => ({}) }));

const concept = (slug: string) => ({ slug, mtime: 1 });

describe("the code reader of the chosen concept", () => {
  it("is not brought back by choosing the same concept again", () => {
    const { result, rerender } = renderHook(
      ({ selectedId }: { selectedId: string | null }) => useConceptCodeReader({ concept: concept("capabilities/pay"), selectedId, vaultPath: "/folder" }),
      { initialProps: { selectedId: "capability:pay" as string | null } },
    );
    act(() => result.current.toggle());
    expect(result.current.readerOpen).toBe(true);
    rerender({ selectedId: null });
    rerender({ selectedId: "capability:pay" });
    expect(result.current.readerOpen).toBe(false);
  });

  it("takes one Escape for itself before the map lets the concept go", () => {
    const letGo = vi.fn();
    const close = vi.fn();
    const { rerender } = renderHook(
      ({ isOpen }) => {
        useCodeReaderEscape(isOpen, close);
        useScreenEscape(true, () => { letGo(); });
      },
      { initialProps: { isOpen: false } },
    );
    rerender({ isOpen: true });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
    expect(letGo).not.toHaveBeenCalled();
    rerender({ isOpen: false });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(letGo).toHaveBeenCalledOnce();
  });
});
