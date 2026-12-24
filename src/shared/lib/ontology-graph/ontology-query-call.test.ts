import { describe, expect, it } from "vitest";
import { formatQueryOntologyCall } from "./ontology-query-call";

describe("formatQueryOntologyCall", () => {
  it("turns a payload into a query_ontology(...) JSON call string", () => {
    expect(
      formatQueryOntologyCall({ operation: "path", from: "a", to: "b" }),
    ).toBe('query_ontology({"operation":"path","from":"a","to":"b"})');
  });
});
