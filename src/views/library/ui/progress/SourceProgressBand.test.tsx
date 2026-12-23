import { act, render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SourceProgress } from "@/shared/lib/open-vault/library-protocol";

import en from "../../../../../messages/en.json";
import type { ContinueBlocked } from "../../model/sources/continue-batch";
import { SourceProgressBand } from "./SourceProgressBand";

const progress: SourceProgress = {
  total: 6, compiled: 2, blank: 0, percent: 33, underOnePercent: false, today: 2, undated: 0, unit: "day", step: 1, series: [],
  byState: { "not-compiled": 4, compiled: 2, partial: 0, stale: 0, checking: 0, unreadable: 0 },
};

function Band({ next = [], blocked = null, stale = 0, running = [], written = 0 }: Partial<{ stale: number; running: string[]; written: number; next: unknown[]; blocked: ContinueBlocked | null }>) {
  const t = useTranslations("library");
  return <SourceProgressBand progress={{ ...progress, byState: { ...progress.byState, stale, "not-compiled": 4 - stale } }} vaultScope="band-figures" batch={{ next, rest: 0, running: new Set(running), written, send: () => {} } as never}
    blocked={blocked} filter={{ state: null, toggle: () => {}, clear: () => {} } as never} workLine={null} agentName={null} locale="en" t={t} />;
}

const figures = () => [
  screen.getByTestId("library-progress-percent").textContent,
  screen.getByTestId("library-progress-sentence").textContent,
  screen.getByTestId("library-source-states-compiled").textContent?.match(/\d+/)?.[0],
];

afterEach(() => vi.unstubAllGlobals());

describe("the Sources progress band", () => {
  it("says one count in its number, its sentence and its legend in every frame of the first draw", () => {
    let frame: FrameRequestCallback | null = null;
    vi.stubGlobal("requestAnimationFrame", (next: FrameRequestCallback) => { frame = next; return 1; });
    render(<IntlProvider locale="en" messages={en}><Band /></IntlProvider>);
    const truth = ["33%", "2 of 6 sources have a wiki page", "2"];
    expect(figures()).toEqual(truth);
    for (let now = 16; frame && now < 2000; now += 16) {
      const run: FrameRequestCallback = frame;
      frame = null;
      act(() => run(now));
      expect(figures()).toEqual(truth);
    }
  });

  it("counts the changed sources as the legend does", () => {
    render(<IntlProvider locale="en" messages={en}><Band stale={1} /></IntlProvider>);
    expect(figures()[1]).toBe("2 of 6 sources have a current wiki page. 1 changed after the page was written");
    expect(screen.getByTestId("library-source-states-stale").textContent).toContain("1");
  });

  it("says how many pages are being written and how many are done, with no press meanwhile", () => {
    const running = Array.from({ length: 6 }, (_, i) => `sources/${i}.md`);
    const { rerender } = render(<IntlProvider locale="en" messages={en}><Band running={running} /></IntlProvider>);
    expect(screen.getByTestId("library-progress-writing")).toHaveTextContent("Reading 6 sources to write wiki pages");
    expect(screen.queryByTestId("library-progress-continue")).toBeNull();
    rerender(<IntlProvider locale="en" messages={en}><Band running={running} written={2} /></IntlProvider>);
    expect(screen.getByTestId("library-progress-writing")).toHaveTextContent("2 of 6 wiki pages written");
  });

  it("puts the way to connect an agent in the place of a press that cannot run", () => {
    const next = [{ path: "sources/a.md" }];
    const { rerender } = render(<IntlProvider locale="en" messages={en}><Band next={next} blocked={{ reason: "No agent.", door: <a href="/agents">Connect an agent</a> }} /></IntlProvider>);
    expect(screen.getByRole("link", { name: "Connect an agent" })).toBeInTheDocument();
    expect(screen.queryByTestId("library-progress-continue")).toBeNull();
    rerender(<IntlProvider locale="en" messages={en}><Band next={next} blocked={{ reason: "Looking for an agent.", door: null }} /></IntlProvider>);
    expect(screen.getByTestId("library-progress-continue")).toBeDisabled();
  });
});
