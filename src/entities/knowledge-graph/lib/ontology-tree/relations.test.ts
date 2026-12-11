import { describe, expect, it } from "vitest";
import { isContainmentRelation } from "./relations";

describe("isContainmentRelation", () => {
  it("treats contains and belongs_to as containment", () => {
    expect(isContainmentRelation("contains")).toBe(true);
    expect(isContainmentRelation("belongs_to")).toBe(true);
  });
  it("does not treat dependency or association as containment", () => {
    expect(isContainmentRelation("depends_on")).toBe(false);
    expect(isContainmentRelation("related_to")).toBe(false);
    expect(isContainmentRelation("relates")).toBe(false);
    expect(isContainmentRelation("describes")).toBe(false);
    expect(isContainmentRelation("")).toBe(false);
  });
});
