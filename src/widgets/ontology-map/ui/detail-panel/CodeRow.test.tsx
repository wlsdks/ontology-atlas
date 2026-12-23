import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import { CodeRow } from "./CodeRow";

const PATH = "src/features/checkout/lib/pay.ts";

function changedLine(path: string, gone = false) {
  render(
    <IntlProvider locale="en" messages={en}>
      <CodeRow row={{ path: PATH, citeCount: 0, readerOpen: false, onToggle: vi.fn(), changedEvidence: { path, gone } }} />
    </IntlProvider>,
  );
  return screen.getByTestId("map-detail-panel-code-changed").textContent;
}

describe("CodeRow", () => {
  it.each([[false], [true]])("does not write the row's own path a second time (gone: %s)", (gone) => {
    expect(changedLine(PATH, gone)).not.toContain(PATH);
  });
  it("names another file of the concept, which the row does not", () => {
    expect(changedLine("src/other.ts")).toContain("src/other.ts");
  });
});
