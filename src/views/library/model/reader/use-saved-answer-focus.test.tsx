import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { LibrarySelection } from "../library-selection";
import { useSavedAnswerFocus } from "./use-saved-answer-focus";

const SAVED = "wiki/answers/q";

/** A reader whose Save names the answer it is about to open, as the Library's save does. */
function Reader({ opened, shown }: { opened: LibrarySelection; shown: string | null }) {
  const { answerRefreshButtonRef, pendingAnswerFocus: pendingRef } = useSavedAnswerFocus(opened, shown);
  return (
    <>
      <button onClick={() => { pendingRef.current = SAVED; }}>Save</button>
      {shown ? <button ref={answerRefreshButtonRef}>Refresh</button> : null}
    </>
  );
}

describe("focus after saving an answer", () => {
  it("lands on the refresh button in the commit that shows the saved answer", () => {
    const view = render(<Reader opened={null} shown={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    view.rerender(<Reader opened={{ kind: "wiki", slug: SAVED }} shown={null} />);
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    view.rerender(<Reader opened={{ kind: "wiki", slug: SAVED }} shown={SAVED} />);
    expect(screen.getByRole("button", { name: "Refresh" })).toHaveFocus();
  });

  it("forgets the request when another page opens first", () => {
    const view = render(<Reader opened={null} shown={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    view.rerender(<Reader opened={{ kind: "wiki", slug: "wiki/other" }} shown={null} />);
    view.rerender(<Reader opened={{ kind: "wiki", slug: SAVED }} shown={SAVED} />);
    expect(screen.getByRole("button", { name: "Refresh" })).not.toHaveFocus();
  });
});
