import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { Select, type SelectOption } from "./select";
import { Dialog } from "../surfaces/dialog";

const OPTIONS: SelectOption[] = [
  { value: "capability", label: "역량", description: "coherent behavior" },
  { value: "element", label: "요소" },
  { value: "domain", label: "도메인" },
];

function Harness({ initial = "", onChange }: { initial?: string; onChange?: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <Select
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange?.(v);
      }}
      options={OPTIONS}
      placeholder="종류 선택"
      ariaLabel="종류"
      data-testid="kind"
    />
  );
}

describe("Select — trigger + roles", () => {
  it("renders a combobox trigger with placeholder when unselected", () => {
    render(<Harness />);
    const trigger = screen.getByRole("combobox", { name: "종류" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    expect(trigger).toHaveTextContent("종류 선택");
  });

  it("shows the selected option label on the trigger", () => {
    render(<Harness initial="element" />);
    expect(screen.getByRole("combobox", { name: "종류" })).toHaveTextContent("요소");
  });

  it("has no listbox in the DOM until opened", () => {
    render(<Harness />);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});

describe("Select — open / close", () => {
  it("opens on click and renders one option per item with roles", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("combobox"));
    const listbox = screen.getByRole("listbox");
    expect(listbox).toBeInTheDocument();
    const options = within(listbox).getAllByRole("option");
    expect(options).toHaveLength(3);
    expect(screen.getByRole("combobox")).toHaveAttribute("aria-expanded", "true");
  });

  it("marks the selected option aria-selected", () => {
    render(<Harness initial="domain" />);
    fireEvent.click(screen.getByRole("combobox"));
    const selected = screen.getByRole("option", { name: /도메인/ });
    expect(selected).toHaveAttribute("aria-selected", "true");
  });

  it("closes on Escape and restores focus to the trigger", () => {
    render(<Harness />);
    const trigger = screen.getByRole("combobox");
    fireEvent.click(trigger);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("closes on outside pointer down", () => {
    render(
      <div>
        <Harness />
        <button type="button">밖</button>
      </div>,
    );
    fireEvent.click(screen.getByRole("combobox"));
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole("button", { name: "밖" }));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});

describe("Select — selection", () => {
  it("selects an option on click and fires onChange", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: /요소/ }));
    expect(onChange).toHaveBeenCalledWith("element");
    expect(screen.getByRole("combobox")).toHaveTextContent("요소");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("fades a picked list out without travel, unreachable while it leaves, and a dismissal on its own exit", async () => {
    render(<Harness />);
    const trigger = screen.getByRole("combobox");
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("option", { name: /요소/ }));
    const leaving = document.querySelector('[data-testid="kind-listbox"]');
    expect(leaving, "a pick still fades its list rather than cutting it").toHaveAttribute("data-state", "picked");
    expect(leaving).toHaveAttribute("inert");
    expect(leaving).toHaveAttribute("aria-hidden", "true");
    await waitFor(() => expect(document.querySelector('[data-testid="kind-listbox"]')).toBeNull());

    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(document.querySelector('[data-testid="kind-listbox"]')).toHaveAttribute("data-state", "closed");
  });

  it("runs afterPick only once the picked list has gone, and never for a dismissal", async () => {
    const listOnScreenAtAfterPick: boolean[] = [];
    const afterPick = vi.fn(() => {
      listOnScreenAtAfterPick.push(document.querySelector('[data-testid="kind-listbox"]') !== null);
    });
    render(<Select value="" onChange={() => {}} afterPick={afterPick} options={OPTIONS} ariaLabel="kind" data-testid="kind" />);
    const trigger = screen.getByRole("combobox");
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: "Escape" });
    await waitFor(() => expect(document.querySelector('[data-testid="kind-listbox"]')).toBeNull());
    expect(afterPick).not.toHaveBeenCalled();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("option", { name: /요소/ }));
    expect(afterPick).not.toHaveBeenCalled();
    await waitFor(() => expect(afterPick).toHaveBeenCalledWith("element"));
    expect(listOnScreenAtAfterPick).toEqual([false]);
  });

  it("runs afterPick at once for a typeahead pick on the closed trigger, where no list is shown", () => {
    const afterPick = vi.fn();
    render(<Select value="" onChange={() => {}} afterPick={afterPick} options={OPTIONS} ariaLabel="kind" data-testid="kind" />);
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "도" });
    expect(afterPick).toHaveBeenCalledWith("domain");
  });

  it("removes a picked list in the pick's own frame under reduced motion", async () => {
    const matchMedia = vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion: reduce"),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    try {
      const afterPick = vi.fn();
      render(<Select value="" onChange={() => {}} afterPick={afterPick} options={OPTIONS} ariaLabel="kind" data-testid="kind" />);
      fireEvent.click(screen.getByRole("combobox"));
      fireEvent.click(screen.getByRole("option", { name: /요소/ }));
      expect(document.querySelector('[data-testid="kind-listbox"]')).toBeNull();
      await waitFor(() => expect(afterPick).toHaveBeenCalledWith("element"));
    } finally {
      matchMedia.mockRestore();
    }
  });
});

describe("Select — keyboard navigation", () => {
  it("opens with ArrowDown and sets aria-activedescendant", () => {
    render(<Harness />);
    const trigger = screen.getByRole("combobox");
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-activedescendant");
  });

  it("ArrowDown then Enter commits the next option", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const trigger = screen.getByRole("combobox");
    fireEvent.keyDown(trigger, { key: "ArrowDown" }); // open, active 0
    fireEvent.keyDown(trigger, { key: "ArrowDown" }); // active 1
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("element");
  });

  it("Home / End jump to first / last active option", () => {
    render(<Harness />);
    const trigger = screen.getByRole("combobox");
    fireEvent.keyDown(trigger, { key: "ArrowDown" }); // open
    fireEvent.keyDown(trigger, { key: "End" });
    const last = screen.getByRole("option", { name: /도메인/ });
    expect(last).toHaveAttribute("data-active", "true");
    fireEvent.keyDown(trigger, { key: "Home" });
    const first = screen.getByRole("option", { name: /역량/ });
    expect(first).toHaveAttribute("data-active", "true");
  });

  it("type-ahead highlights the matching option when open", () => {
    render(<Harness />);
    const trigger = screen.getByRole("combobox");
    fireEvent.keyDown(trigger, { key: "ArrowDown" }); // open
    fireEvent.keyDown(trigger, { key: "도" });
    expect(screen.getByRole("option", { name: /도메인/ })).toHaveAttribute("data-active", "true");
  });
});

describe("Select — disabled", () => {
  it("does not open when disabled", () => {
    render(
      <Select value="" onChange={() => {}} options={OPTIONS} ariaLabel="종류" disabled />,
    );
    fireEvent.click(screen.getByRole("combobox"));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("keeps a disabled option reachable by arrow but never picks it, by key, click or typeahead", () => {
    const onChange = vi.fn();
    render(
      <Select
        value="a"
        onChange={onChange}
        ariaLabel="Who answers"
        options={[
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta", disabled: true },
        ]}
      />,
    );
    const trigger = screen.getByRole("combobox");
    fireEvent.keyDown(trigger, { key: "b" });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const beta = screen.getByRole("option", { name: /Beta/ });
    expect(beta).toHaveAttribute("data-active", "true");
    expect(beta).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(beta);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });
});

describe("Select — groups", () => {
  const GROUPED: SelectOption[] = [
    { value: "runtime:claude", label: "Claude Code", group: "agents" },
    { value: "direct:anthropic", label: "Anthropic", description: "API key", group: "direct" },
    { value: "direct:local", label: "llama3", description: "Local model", group: "direct" },
  ];
  const GROUPS = [
    { id: "agents", label: "Your coding agents", description: "Runs in that program" },
    { id: "direct", label: "Direct to a model" },
  ];

  it("names each group for assistive technology and keeps every option in one keyboard order", () => {
    const onChange = vi.fn();
    render(<Select value="runtime:claude" onChange={onChange} options={GROUPED} groups={GROUPS} ariaLabel="Who answers" />);
    const trigger = screen.getByRole("combobox");
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const listbox = screen.getByRole("listbox");
    const groups = within(listbox).getAllByRole("group");
    expect(groups).toHaveLength(2);
    expect(within(groups[0]!).getAllByRole("option")).toHaveLength(1);
    expect(within(groups[1]!).getAllByRole("option")).toHaveLength(2);
    expect(screen.getByRole("group", { name: "Direct to a model" })).toBe(groups[1]);
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("direct:anthropic");
  });

  it("draws no heading when the options carry no group", () => {
    render(<Select value="" onChange={() => {}} options={OPTIONS} ariaLabel="종류" />);
    fireEvent.click(screen.getByRole("combobox"));
    expect(within(screen.getByRole("listbox")).queryAllByRole("group")).toHaveLength(0);
  });
});

/**
 * An `overflow: hidden` ancestor (`.ai-row-disclosure`, which needs it for its height
 * transition) clipped the list, so the list must render outside it.
 */
describe("Select listbox lives outside clipping ancestors", () => {
  it("portals the listbox under body rather than the trigger subtree", () => {
    const { container } = render(<Harness />);
    fireEvent.click(screen.getByRole("combobox"));
    const listbox = screen.getByRole("listbox");
    expect(container.contains(listbox)).toBe(false);
    expect(document.body.contains(listbox)).toBe(true);
  });

  it("fixes the listbox in viewport coordinates and places it itself", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("combobox"));
    const listbox = screen.getByRole("listbox");
    expect(listbox).toHaveClass("fixed");
    // The direction must be in the DOM to be measured or audited.
    expect(listbox).toHaveAttribute("data-placement");
    expect(listbox.style.maxHeight).not.toBe("");
  });

  it("slides a wide listbox from a right-edge trigger back inside the window", () => {
    // jsdom has no layout, so the rects are stated: a trigger at 620 in a 1000px window and a
    // 400px list, which runs 28px past the 8px viewport pad.
    const rect = (left: number, width: number) =>
      ({ left, right: left + width, width, top: 300, bottom: 336, height: 36, x: left, y: 300 }) as DOMRect;
    const spy = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: Element) {
        if (this.getAttribute("role") === "combobox") return rect(620, 200);
        if (this.getAttribute("role") === "listbox") return rect(620, 400);
        return rect(0, 0);
      });
    const width = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
    try {
      render(<Harness />);
      fireEvent.click(screen.getByRole("combobox"));
      const listbox = screen.getByRole("listbox");
      expect(listbox.style.left).toBe("592px");
      expect(listbox.style.minWidth).toBe("200px");
    } finally {
      spy.mockRestore();
      Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    }
  });

  it("does not treat a pointerdown on the portalled listbox as an outside click", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("combobox"));
    const option = screen.getByRole("option", { name: /요소/ });
    fireEvent.pointerDown(option);
    // Closing here would swallow the following click and make nothing selectable.
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });
});

/**
 * The exiting frame stays visible but leaves the accessibility tree, or a screen reader keeps
 * announcing a closed list.
 */
describe("Select exit frame", () => {
  it("removes the listbox from the accessibility tree and makes it inert on close", () => {
    render(<Harness />);
    const trigger = screen.getByRole("combobox");
    fireEvent.click(trigger);
    const listbox = screen.getByRole("listbox");
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(listbox).toHaveAttribute("aria-hidden", "true");
    expect(listbox).toHaveAttribute("inert");
    expect(listbox).toHaveAttribute("data-state", "closed");
  });
});


describe("Select inside a dialog", () => {
  it("dismisses choices before its dialog and returns focus to the trigger", () => {
    const close = vi.fn();
    render(<Dialog open onClose={close} aria-label="Read coverage"><button>Close coverage</button><Harness /></Dialog>);
    const trigger = screen.getByRole("combobox");
    fireEvent.click(trigger);
    const list = screen.getByRole("listbox");
    expect(screen.getByRole("dialog").contains(list)).toBe(true);
    expect(trigger).toHaveFocus();
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
  });

  it("says its own words in place of the value, and names what a marked option stands for", () => {
    render(<Select value="a" says="Another branch" ariaLabel="Another branch" options={[{ value: "a", label: "main" }, { value: "b", label: "develop", marked: "Changed" }]} onChange={vi.fn()} />);
    const trigger = screen.getByRole("combobox");
    expect(trigger).toHaveTextContent("Another branch");
    expect(trigger).not.toHaveTextContent("main");
    fireEvent.click(trigger);
    expect(screen.getByRole("option", { name: /main/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("option", { name: /develop/ })).toHaveAccessibleName(/Changed/);
  });
});
