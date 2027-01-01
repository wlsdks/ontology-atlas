import { render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import type { LibrarySourceRow } from "@/entities/docs-vault";

import en from "../../../../../messages/en.json";
import { SourceReader } from "./SourceReader";

const read = vi.hoisted(() => ({ line: "" }));
vi.mock("../../lib/sources/use-source-text", () => ({
  useSourceText: () => ({ phase: "read", error: null, text: { format: "text", stopped: null, units: [{ anchor: "l1", kind: "line", text: read.line }] } }),
}));

const ROW = { path: "sources/notes.txt", name: "notes.txt", bytes: 12, mtime: 1, state: "new" } as unknown as LibrarySourceRow;
const nothing = () => {};

function Reader() {
  const t = useTranslations("library");
  return (
    <SourceReader row={ROW} anchor={null} rootPath="/vault" asked={null} writeUps={[]} writing={{ fileManager: "Finder" } as never} added={{ files: [], waiting: [], writing: {} as never, undo: null }} earlierSources={new Set()} onReveal={nothing} revealLabel="Show" onOpenSource={nothing} onOpenWiki={nothing} locale="en" t={t} />
  );
}

describe("a source whose text could not all be read", () => {
  it.each([["Caf\uFFFD", true], ["Café", false]])("says so above %s: %s", (line, isTold) => {
    read.line = line;
    render(<IntlProvider locale="en" messages={en}><Reader /></IntlProvider>);
    expect(screen.queryAllByText(/This file is not UTF-8 text/)).toHaveLength(isTold ? 1 : 0);
  });
});
