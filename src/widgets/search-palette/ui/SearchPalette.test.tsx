import { useLayoutEffect, useState, type ReactNode } from "react";
import {
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
  waitForElementToBeRemoved,
  within,
} from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Project } from "@/entities/project";
import { LocalVaultContext, type LocalVaultValue } from "@/entities/vault-session/model/vault-provider/local-vault-context";
import enMessages from "../../../../messages/en.json";
import { SearchPalette } from "./SearchPalette";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn(), replace: vi.fn() }) };
});

vi.mock("@/features/taxonomy", () => ({
  useTaxonomy: () => ({
    categoryLabel: (id?: string) => id ?? "—",
    statusLabel: (id?: string) => id ?? "—",
    categories: [],
    statuses: [],
  }),
}));

beforeAll(() => {
  // Unimplemented in jsdom — used to scroll the active row.
  window.HTMLElement.prototype.scrollIntoView = () => {};
});

function render(ui: React.ReactElement) {
  return rtlRender(
    <LocalVaultContext.Provider value={{ status: "idle", manifest: null } as unknown as LocalVaultValue}>
      <IntlProvider locale="en" messages={enMessages}>
        {ui}
      </IntlProvider>
    </LocalVaultContext.Provider>,
  );
}

/** SearchPalette implements Escape, the Tab trap and trigger focus return itself; pinned here. */
function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open trigger
      </button>
      <SearchPalette
        open={open}
        onClose={() => setOpen(false)}
        projects={[]}
        onSelect={() => {}}
      />
    </>
  );
}

describe("SearchPalette", () => {
  it('renders as role=dialog when open', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "open trigger" }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it('closes on Escape and unmounts after the exit animation', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "open trigger" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });

    // The exit unmounts only after the spring plays through (AnimatePresence).
    await waitForElementToBeRemoved(() => screen.queryByRole("dialog"));
  });

  it('accepts Escape during the visible mount before passive effects', () => {
    const close = vi.fn();
    function ImmediateEscape() {
      useLayoutEffect(() => {
        expect(document.querySelector('#project-search-input')).not.toBeNull();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }, []);
      return null;
    }
    render(<><SearchPalette open onClose={close} projects={[]} onSelect={() => {}} /><ImmediateEscape /></>);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('returns focus to the trigger when closed', async () => {
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "open trigger" });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.keyDown(window, { key: "Escape" });

    await waitForElementToBeRemoved(() => screen.queryByRole("dialog"));

    // AnimatePresence removes the dialog before every effect cleanup finishes, so under load focus
    // returns one tick later.
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('marks the scrim and panel with data-overlay-spring', () => {
    render(
      <SearchPalette open onClose={() => {}} projects={[]} onSelect={() => {}} />,
    );

    expect(
      document.querySelectorAll('[data-overlay-spring="true"]').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("finds a project by Korean initials or its stack and labels the field that matched", () => {
    const cart = {
      slug: "cart",
      name: "장바구니",
      description: "",
      tags: [],
      stack: ["React"],
      links: [],
      dependencies: [],
      screenshots: [],
      createdAt: new Date("2026-04-01T00:00:00Z"),
      updatedAt: new Date("2026-04-20T00:00:00Z"),
    } as unknown as Project;
    render(<SearchPalette open onClose={() => {}} projects={[cart]} onSelect={() => {}} />);
    const input = screen.getByRole("textbox", { name: "Project search" });
    const row = () => screen.getByRole("option", { name: /장바구니/ });

    fireEvent.change(input, { target: { value: "ㅈㅂㄱㄴ" } });
    expect(within(row()).getByText("Name")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "react" } });
    expect(within(row()).getByText("Stack")).toBeInTheDocument();
  });

  it("marks the part of the name that Korean initials matched", () => {
    const cart = { slug: "cart", name: "장바구니 담기", description: "", tags: [], stack: [], updatedAt: new Date() };
    render(<SearchPalette open onClose={() => {}} projects={[cart as unknown as Project]} onSelect={() => {}} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Project search" }), { target: { value: "ㅈㅂㄱㄴ" } });

    const option = screen.getByRole("option", { name: /장바구니/ });
    expect(within(option).getByText("장바구니").tagName).toBe("MARK");
  });
});
