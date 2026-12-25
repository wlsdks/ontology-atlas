import { fireEvent, render, screen, within } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";

import type { ConceptCodeLink } from "@/shared/lib/project-source/concept-code-link";
import en from "../../../../messages/en.json";
import { CodeLocationsSection } from "./CodeLocationsSection";

const words = en.codeReader;

function draw(link: Partial<ConceptCodeLink> | null, paths: string[] = [], gone: string | null = null, ownPath: string | null = link?.own ?? null) {
  const presses = { onPick: vi.fn(), onConnect: vi.fn(), onUnlink: vi.fn() };
  const view = render(
    <IntlProvider locale="en" messages={en}>
      <CodeLocationsSection
        paths={paths}
        ownPath={ownPath}
        changedEvidence={gone === null ? null : { path: gone, gone: true }}
        link={link && { own: null, isWanted: true, folder: "ready", refusal: null, isBusy: false, onPick: presses.onPick, onConnect: presses.onConnect, ...link }}
        headingClass=""
      />
    </IntlProvider>,
  );
  return { ...presses, view };
}

it("offers a file for a concept without one and says what for", () => {
  const { onPick } = draw({});
  expect(screen.getByText(words.link.why)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: words.link.pick }));
  expect(onPick).toHaveBeenCalledOnce();
});

it("promises no Review where no Git compares the file", () => {
  draw({ folder: "uncompared" });
  expect(screen.getByText(words.link.whyUncompared)).toBeVisible();
  expect(screen.queryByText(words.link.why)).toBeNull();
  expect(screen.getByRole("button", { name: words.link.pick })).toBeVisible();
});

it("leads to the code folder first when none can be read", () => {
  const { onConnect, onPick } = draw({ folder: "unconnected" });
  expect(screen.getByText(words.link.unconnected)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: words.state.connect }));
  expect(onConnect).toHaveBeenCalledOnce();
  expect(onPick).not.toHaveBeenCalled();
});

it("says why a file was not linked in place of the invitation", () => {
  draw({ refusal: "Not linked." });
  expect(screen.getByRole("alert")).toHaveTextContent("Not linked.");
  expect(screen.queryByText(words.link.why)).toBeNull();
});

it("unlinks only the file the document names as its own", () => {
  const onUnlink = vi.fn();
  draw({ own: "src/a.ts", isWanted: false, onUnlink }, ["src/a.ts", "src/b.ts"]);
  const [own, other] = screen.getAllByRole("listitem");
  expect(within(other!).queryByRole("button", { name: words.link.unlink })).toBeNull();
  fireEvent.click(within(own!).getByRole("button", { name: words.link.unlink }));
  expect(onUnlink).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: words.link.pick })).toBeNull();
});

it("offers another file once the named one is gone", () => {
  draw({ own: "src/a.ts" }, ["src/a.ts"], "src/a.ts");
  expect(screen.getByText(words.row.goneHere)).toBeVisible();
  expect(screen.getByRole("button", { name: words.link.pickAnother })).toBeVisible();
});

it("is not there while nothing is known, nor for a concept nobody can link", () => {
  expect(draw({ folder: "reading" }).view.container).toBeEmptyDOMElement();
  expect(draw(null).view.container).toBeEmptyDOMElement();
});

it("unlinks the document's own file however its path is spelled, and no file the body cites", () => {
  draw({ own: "./src/a.ts", isWanted: false, onUnlink: vi.fn() }, ["src/a.ts", "src/b.ts"], null, "src/a.ts");
  expect(screen.getAllByRole("button", { name: words.link.unlink })).toHaveLength(1);
});
