import { describe, expect, it } from "vitest";
import { resolveProjectDescription } from "./project-description";

const project = { description: "Cut by the list…" };

describe("resolveProjectDescription", () => {
  it("keeps every sentence of a written description", () => {
    const description = "Sells one thing well. It ships weekly. Returns are free.";
    expect(resolveProjectDescription({ frontmatter: { description }, definitionPreview: "Body." }, project, "Body.")).toEqual({ text: description, editable: true });
  });

  it("shows the document's whole first paragraph when no description is written, a blank one included", () => {
    const definitionPreview = "Sells one thing well. ".repeat(30).trim();
    for (const frontmatter of [{}, { description: "  " }]) {
      expect(resolveProjectDescription({ frontmatter, definitionPreview }, project, "x")).toEqual({ text: definitionPreview, editable: true });
    }
  });

  it("shows a sentence from under a section without offering an edit", () => {
    expect(resolveProjectDescription({ frontmatter: {}, definitionUnread: true }, project, "A store that sells one thing. It ships weekly.")).toEqual({
      text: "A store that sells one thing.",
      editable: false,
    });
  });

  it("offers an empty field only when the document says nothing", () => {
    expect(resolveProjectDescription({ frontmatter: {} }, project, "")).toEqual({ text: "", editable: true });
    expect(resolveProjectDescription({ frontmatter: {}, definitionUnread: true }, project, "")).toEqual({ text: "", editable: false });
  });
});
