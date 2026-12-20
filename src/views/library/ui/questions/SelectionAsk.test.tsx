import { fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider, useTranslations } from "use-intl";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";

import enMessages from "../../../../../messages/en.json";
import { SelectionAsk } from "./SelectionAsk";

type OnAsk = Parameters<typeof SelectionAsk>[0]["onAsk"];

function Harness({ onAsk, disabled = false }: { onAsk: OnAsk; disabled?: boolean }) {
  const t = useTranslations("library");
  const ref = useRef<HTMLDivElement | null>(null);
  return (
    // The same shape as LibraryPage: the chip lives inside the positioned body box.
    <div ref={ref} data-testid="body" className="relative">
      <p data-testid="passage">The budget becomes 221,400 after the change request.</p>
      <SelectionAsk containerRef={ref} onAsk={onAsk} disabled={disabled} t={t} />
    </div>
  );
}

function mount(onAsk: OnAsk, disabled = false) {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <Harness onAsk={onAsk} disabled={disabled} />
    </IntlProvider>,
  );
}

async function selectPassage() {
  const node = screen.getByTestId("passage").firstChild as Text;
  const range = document.createRange();
  range.setStart(node, 4);
  range.setEnd(node, 30);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  fireEvent.mouseUp(screen.getByTestId("body"));
  await screen.findByRole("complementary");
  await waitFor(() => expect(screen.getByTestId("body").dataset.selecting).toBe("true"));
}

describe("select a passage, ask the agent about it", () => {
  it("sends the chosen question with the exact passage", async () => {
    const onAsk = vi.fn();
    mount(onAsk);
    await selectPassage();
    fireEvent.click(screen.getByTestId("library-ask-disagreement"));
    expect(onAsk).toHaveBeenCalledWith("budget becomes 221,400 aft", "disagreement", undefined);
  });
});
