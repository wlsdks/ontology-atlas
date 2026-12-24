import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";

import messages from "../../../../../messages/en.json";

import { FileSentence } from "./FileSentence";

const presses = { onPutBack: vi.fn(), onShowTrashed: vi.fn(), onReadAgain: vi.fn(), onShowInFolder: vi.fn() };

it.each([
  [false, "orders.ts is back as it was."],
  [true, "orders.ts has its text back, but it is no longer staged."],
])("says after Put back whether the file lost its staging: %s", (unstaged, words) => {
  render(
    <IntlProvider locale="en" messages={messages}>
      <FileSentence vaultPath="/repo" said={{ path: "src/orders.ts", at: 0, from: null, kind: "putBack", unstaged }} presses={presses} />
    </IntlProvider>,
  );
  expect(screen.getByText(words)).toBeInTheDocument();
});
