import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OntologyMapKindGlyph } from "./map-kind-glyph";

describe("OntologyMapKindGlyph", () => {
  it("draws a page, never another kind's silhouette, for a kind the map does not draw", () => {
    // A kind the map does not draw must not borrow the element's square.
    const element = render(<OntologyMapKindGlyph kind="element" />);
    const elementShape = element.container.querySelector("svg")?.innerHTML;
    element.unmount();
    for (const kind of ["document", "vault-readme", "not-a-kind", ""]) {
      const { container, unmount } = render(<OntologyMapKindGlyph kind={kind} size={12} />);
      const svg = container.querySelector("svg")!;
      expect(svg.getAttribute("data-kind-glyph")).toBe("document");
      // No silhouette of the four map kinds (hex, chip, circle, via-pad) is drawn.
      expect(svg.querySelector("polygon, rect, circle")).toBeNull();
      expect(svg.innerHTML).not.toBe(elementShape);
      expect(svg.getAttribute("width")).toBe("12");
      unmount();
    }
  });
});
