import { act, render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SourceProgress } from "@/shared/lib/open-vault/library-protocol";

import en from "../../../../../messages/en.json";
import { SourceProgressBand } from "./SourceProgressBand";

const progress: SourceProgress = {
  total: 6, compiled: 2, blank: 0, percent: 33, underOnePercent: false, today: 2, undated: 0, unit: "day", step: 1, series: [],
  byState: { "not-compiled": 4, compiled: 2, partial: 0, stale: 0, checking: 0, unreadable: 0 },
};

function Band() {
  const t = useTranslations("library");
  return <SourceProgressBand progress={progress} vaultScope="band-figures" batch={{ next: [], rest: 0, running: new Set(), send: () => {} } as never}
    blocked={null} filter={{ state: null, toggle: () => {}, clear: () => {} } as never} workLine={null} agentName={null} locale="en" t={t} />;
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
});
