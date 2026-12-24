import { describe, expect, it } from "vitest";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { screensNamed, type SearchScreen } from "./screen-matches";

const screen = (id: "automations" | "changes" | "git" | "agents", name: string, words: string[]): SearchScreen => ({
  id, destination: id, address: DESTINATION_ADDRESS[id], name, words,
});
const SCREENS = [
  screen("changes", "리뷰", ["다시 볼 곳", "변경"]),
  screen("automations", "자동화", ["예약", "지도 점검", "map check"]),
  screen("git", "Git", ["커밋"]),
  screen("agents", "Agent setup", ["Claude", "점검표"]),
];
const found = (query: string) => screensNamed(query, SCREENS).map(({ screen: { id } }) => id);

describe("screensNamed", () => {
  it("finds a screen by its name, by the work done there and while a syllable is typed", () => {
    expect(found("자동화")).toEqual(["automations"]);
    expect(found("자도")).toEqual(["automations"]);
    expect(found("setup")).toEqual(["agents"]);
    expect(found("지도점검")).toEqual(["automations"]);
    expect(found("Map ch")).toEqual(["automations"]);
  });

  it("puts a screen named so before one only described so", () => {
    const named = [...SCREENS, screen("git", "점검", [])];
    expect(screensNamed("점검", named).map(({ screen: { name }, foundBy }) => [name, foundBy])).toEqual([
      ["점검", undefined], ["자동화", "지도 점검"], ["Agent setup", "점검표"],
    ]);
  });

  it("answers nothing for one letter, the middle of a word or no name", () => {
    expect(found("g")).toEqual([]);
    expect(found("laude")).toEqual([]);
    expect(found("결제")).toEqual([]);
  });
});
