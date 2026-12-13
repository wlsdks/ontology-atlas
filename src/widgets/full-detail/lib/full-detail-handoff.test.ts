import { describe, expect, it } from "vitest";
import { formatFullDetailHandoffChain } from "./full-detail-handoff";

describe("formatFullDetailHandoffChain", () => {
  it('builds the get_concepts, find_backlinks, reachability call chain', () => {
    expect(formatFullDetailHandoffChain("domains/onboarding-ux", 3)).toBe(
      'get_concepts({slugs:["domains/onboarding-ux"]}) → find_backlinks({slug:"domains/onboarding-ux"}) → query_ontology({operation:"reachability", slug:"domains/onboarding-ux", direction:"outgoing", depth:3})',
    );
  });

  it('passes the selected step as the depth reachability takes', () => {
    expect(formatFullDetailHandoffChain("capabilities/foo", 1)).toContain(
      'query_ontology({operation:"reachability", slug:"capabilities/foo", direction:"outgoing", depth:1})',
    );
  });
});
