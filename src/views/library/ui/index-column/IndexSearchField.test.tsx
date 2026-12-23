import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { useScreenEscape } from "@/shared/lib/overlays/escape-layers";

import { IndexSearchField } from "./IndexSearchField";

afterEach(cleanup);

const t = Object.assign((key: string) => key, { rich: (key: string) => key }) as never;

function Column({ onClosePage }: { onClosePage: () => void }) {
  const [query, setQuery] = useState("");
  useScreenEscape(true, onClosePage);
  return (
    <IndexSearchField
      query={query}
      onQueryChange={setQuery}
      needle={query}
      search={{ phase: "idle", readCount: 0, plannedCount: 0, capped: false, unreadCount: 0, passageCount: 0 }}
      readingShown={false}
      sourceMatchCount={0}
      pageMatchCount={0}
      counted
      hosted={false}
      trailing={null}
      t={t}
    />
  );
}

it("clears a filled field with the first Escape and leaves the next one to the open page", () => {
  const closePage = vi.fn();
  render(<Column onClosePage={closePage} />);
  const field = screen.getByTestId<HTMLInputElement>("library-search");
  fireEvent.change(field, { target: { value: "refund" } });

  fireEvent.keyDown(field, { key: "Escape", isComposing: true });
  expect(field.value).toBe("refund");

  closePage.mockClear();
  fireEvent.keyDown(field, { key: "Escape" });
  expect(field.value).toBe("");
  expect(closePage).not.toHaveBeenCalled();

  fireEvent.keyDown(field, { key: "Escape" });
  expect(closePage).toHaveBeenCalledOnce();
});
