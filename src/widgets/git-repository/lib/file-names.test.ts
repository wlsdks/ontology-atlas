import { expect, it } from "vitest";

import { firstAndMore, foldersBeside, namesOf } from "./file-names";

it("names one file and counts the others", () => {
  expect(firstAndMore(["src/app.ts"])).toEqual({ name: "app.ts", more: 0 });
  expect(firstAndMore(["app.ts", "b.ts", "c.ts"])).toEqual({ name: "app.ts", more: 2 });
});

it("names files in a row, and two of one name by their paths", () => {
  expect(namesOf(["a/index.ts", "b/index.ts", "c/app.ts"], 5)).toEqual({ names: ["a/index.ts", "b/index.ts", "app.ts"], more: 0 });
  expect(namesOf(["1.ts", "2.ts", "3.ts"], 2)).toEqual({ names: ["1.ts", "2.ts"], more: 1 });
});

it("stands the last part of the folder beside a name, and the whole of it where two files would read the same", () => {
  const paths = ["app.ts", "src/map/model/index.ts", "src/git/model/index.ts", "src/git/ui/index.ts"];
  expect([...foldersBeside(paths).values()]).toEqual(["", "src/map/model", "src/git/model", "ui"]);
});
