import { fireEvent, render as rtlRender, screen, within } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../messages/en.json";
import { NewDocKindDialog } from "./NewDocKindDialog";

function render(ui: React.ReactElement) {
  return rtlRender(
    <IntlProvider locale="en" messages={enMessages}>
      {ui}
    </IntlProvider>,
  );
}

describe("NewDocKindDialog", () => {
  it("focuses the first kind button on open", () => {
    render(<NewDocKindDialog open onSelect={() => {}} onClose={() => {}} />);

    const firstKindButton = within(screen.getByRole("dialog")).getAllByRole(
      "button",
    )[0];
    expect(document.activeElement).toBe(firstKindButton);
  });

  it("calls onClose on Escape", () => {
    const onClose = vi.fn();
    render(<NewDocKindDialog open onSelect={() => {}} onClose={onClose} />);

    fireEvent.keyDown(window, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks for a title after choosing a kind and submits both", () => {
    const onSelect = vi.fn();
    render(<NewDocKindDialog open onSelect={onSelect} onClose={() => {}} />);

    fireEvent.click(screen.getByText("Domain"));

    expect(onSelect).not.toHaveBeenCalled();
    const title = screen.getByRole("textbox");
    fireEvent.change(title, { target: { value: "Example domain" } });
    fireEvent.submit(title.closest("form")!);
    expect(onSelect).toHaveBeenCalledWith("domain", "Example domain");
  });

  it("asks a capability which domain it goes in, starting at the open one, and a domain nothing", () => {
    const onSelect = vi.fn();
    const domains = [{ slug: "domains/orders", title: "Orders" }];
    const { unmount } = render(<NewDocKindDialog open domains={domains} openDomain="domains/orders" onSelect={onSelect} onClose={() => {}} />);
    fireEvent.click(screen.getByText("Capability"));
    expect(screen.getByRole("combobox", { name: /Domain it belongs to/ })).toHaveTextContent("Orders");
    const title = screen.getByRole("textbox");
    fireEvent.change(title, { target: { value: "Refund" } });
    fireEvent.submit(title.closest("form")!);
    expect(onSelect).toHaveBeenCalledWith("capability", "Refund", "domains/orders");
    unmount();
    render(<NewDocKindDialog open domains={domains} onSelect={onSelect} onClose={() => {}} />);
    fireEvent.click(screen.getByText("Domain"));
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("keeps the title open when creation is refused", async () => {
    const onSelect = vi.fn().mockResolvedValue("Already exists");
    const onClose = vi.fn();
    render(<NewDocKindDialog open onSelect={onSelect} onClose={onClose} />);

    fireEvent.click(screen.getByText("Component"));
    const title = screen.getByRole("textbox");
    fireEvent.change(title, { target: { value: "Existing" } });
    fireEvent.submit(title.closest("form")!);
    await waitFor(() => expect(screen.getByText("Already exists")).toBeInTheDocument());
    expect(title).toHaveValue("Existing");
    expect(onClose).not.toHaveBeenCalled();
  });
});
