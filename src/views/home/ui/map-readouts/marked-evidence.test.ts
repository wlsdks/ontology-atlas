import { describe, expect, it } from "vitest";
import type { MapEvidence } from "@/features/vault-ontology";
import { markedCounts, markedEvidence } from "./marked-evidence";

const evidence = (availability: MapEvidence["availability"], states: [string, "current" | "stale"][]) =>
  ({ availability, states: new Map(states), movedPaths: new Map(), stalePaths: new Map(), unreached: [], untold: new Map() }) as MapEvidence;
const nodes = [
  { id: "pay", kind: "capability" }, { id: "refund", kind: "capability" }, { id: "gift", kind: "capability" }, { id: "card", kind: "element" },
];

describe("what the map marks as to review", () => {
  it("marks a concept the review queue holds although its code still matches", () => {
    const measured = evidence("measured", [["pay", "stale"], ["refund", "current"]]);
    const marked = markedEvidence(measured, new Set(["pay", "refund"]));
    expect(marked.get("refund")).toBe("stale");
    expect(marked.has("gift"), "a concept never compared stays so").toBe(false);
    expect(markedEvidence(measured, new Set(["pay"])), "nothing to add keeps the same states").toBe(measured.states);
  });

  it("marks what is due where no code was compared, and calls nothing else not compared", () => {
    const unread = evidence("unreadable", []);
    const marked = markedEvidence(unread, new Set(["pay"]), nodes.map((node) => node.id));
    expect([...marked]).toEqual([["pay", "stale"], ["refund", "current"], ["gift", "current"], ["card", "current"]]);
    expect(markedCounts(unread, new Set(["pay"]), nodes, false).uncompared).toBe(false);
  });

  it("counts the marks a view draws: Flat rests with no mark for a component", () => {
    const measured = evidence("measured", [["pay", "stale"], ["refund", "current"]]);
    const due = new Set(["pay", "card", "doc:notes/open"]);
    expect(markedCounts(measured, due, nodes, false)).toEqual({ marked: 1, uncompared: true });
    expect(markedCounts(measured, due, nodes, true).marked).toBe(2);
  });
});
