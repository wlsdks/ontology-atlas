import { expect, it } from "vitest";

import { editedFirst } from "./edited-first";

it("puts what was changed over what is new, each in the order it came", () => {
  const row = (path: string, change: "added" | "modified" | "deleted" | "renamed" | "conflict") => ({ path, change });
  const rows = [row("both.md", "conflict"), row("a.md", "added"), row("b.md", "modified"), row("src/c.ts", "added"), row("src/d.ts", "deleted"), row("src/e.ts", "renamed")];
  expect(editedFirst(rows).map(({ path }) => path)).toEqual(["both.md", "b.md", "src/d.ts", "src/e.ts", "a.md", "src/c.ts"]);
});
