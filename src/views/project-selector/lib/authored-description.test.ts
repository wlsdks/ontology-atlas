import { describe, expect, it } from "vitest";
import type { VaultDoc } from "@/entities/docs-vault";
import { resolveAuthoredDescription } from "./authored-description";

/** The project with the description the folder gives it: its body's opening when none is written. */
const named = (description: string) => ({ name: "Ontology Atlas", description });

function doc(frontmatter: Record<string, unknown>): VaultDoc {
  return {
    slug: "ontology-atlas",
    path: "docs/ontology/project.md",
    title: "ontology-atlas",
    tags: [],
    frontmatter,
    updatedAt: "2026-07-17T00:00:00.000Z",
    linksOut: [],
  } as unknown as VaultDoc;
}

describe("resolveAuthoredDescription", () => {
  it("returns the explicit frontmatter description when the user wrote one", () => {
    expect(resolveAuthoredDescription(doc({ description: "A local-first ontology workbench." }))).toBe(
      "A local-first ontology workbench.",
    );
  });

  it("trims surrounding whitespace", () => {
    expect(resolveAuthoredDescription(doc({ description: "  Trimmed.  " }))).toBe("Trimmed.");
  });

  it("cuts a paragraph description at its first sentence", () => {
    const paragraph =
      "Not a real company: an example built so that a first-time visitor can learn how to read the map. " +
      "It draws a small online store that ships physical goods out of a single warehouse.";
    expect(resolveAuthoredDescription(doc({ description: paragraph }))).toBe(
      "Not a real company: an example built so that a first-time visitor can learn how to read the map.",
    );
  });

  it("returns null when frontmatter has no description — never falls back to the body's opening", () => {
    expect(resolveAuthoredDescription(doc({}), named("A memo leaking in: agent-native, human-sovereign."))).toBeNull();
  });

  it("takes the body's first sentence when it names the project", () => {
    const opening =
      "Ontology Atlas is a local-first workbench that keeps one reviewable Markdown record of what this codebase builds, why it has its current boundaries, and what a change would affect. The meaning record lives as Mark…";
    expect(resolveAuthoredDescription(doc({}), { ...named(opening), displayNames: { ko: "온톨로지 아틀라스" } })).toBe(
      "Ontology Atlas is a local-first workbench that keeps one reviewable Markdown record of what this codebase builds, why it has its current boundaries, and what a change would affect.",
    );
  });

  it("still refuses a body that opens with something other than the project's definition", () => {
    expect(resolveAuthoredDescription(doc({}), named(""))).toBeNull();
    expect(resolveAuthoredDescription(doc({}), named("It is a workbench that keeps one record."))).toBeNull();
    expect(resolveAuthoredDescription(doc({}), named("Ontology Atlas is a workbench that keeps one record of what this codebase bui…"))).toBeNull();
  });

  it("returns null for a blank description string", () => {
    expect(resolveAuthoredDescription(doc({ description: "   " }))).toBeNull();
  });

  it("returns null for a non-string description value", () => {
    expect(resolveAuthoredDescription(doc({ description: 42 }))).toBeNull();
  });

  it("returns null when no doc is found for the project slug", () => {
    expect(resolveAuthoredDescription(undefined)).toBeNull();
  });

  it("keeps the first sentence of a long opening paragraph, and refuses one cut short", () => {
    // The folder cuts a borrowed opening at 320 characters and ends it with an ellipsis.
    const long = (first: string) => named(`${`${first} ${"It keeps more detail here. ".repeat(20)}`.slice(0, 320)}…`);
    const sentence = "Ontology Atlas maps what a codebase builds and what each change affects.";
    expect(resolveAuthoredDescription(doc({}), long(sentence))).toBe(sentence);
    expect(resolveAuthoredDescription(doc({}), long(`Ontology Atlas ${"maps code ".repeat(40)}.`))).toBeNull();
    expect(resolveAuthoredDescription(doc({}), long(`Ontology Atlas ${"지".repeat(400)}.`))).toBeNull();
  });
});
