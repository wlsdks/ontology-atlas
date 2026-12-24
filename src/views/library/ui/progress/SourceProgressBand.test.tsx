import { render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it } from "vitest";

import type { SourceProgress } from "@/shared/lib/open-vault/library-protocol";

import en from "../../../../../messages/en.json";
import type { ContinueBlocked } from "../../model/sources/continue-batch";
import { SourceProgressBand } from "./SourceProgressBand";

const progress: SourceProgress = {
  total: 6, compiled: 2, blank: 0, today: 2, undated: 0, unit: "day", step: 1, series: [],
  byState: { "not-compiled": 4, compiled: 2, partial: 0, stale: 0, checking: 0, unreadable: 0 },
};

function Band({ next = [], blocked = null, stale = 0 }: Partial<{ stale: number; next: unknown[]; blocked: ContinueBlocked | null }>) {
  const t = useTranslations("library");
  return <SourceProgressBand progress={{ ...progress, byState: { ...progress.byState, stale, "not-compiled": 4 - stale } }} vaultScope="band-figures" batch={{ next, rest: 0, returned: 0, running: new Set(), start: () => {} } as never}
    blocked={blocked} filter={{ state: null, toggle: () => {}, clear: () => {} } as never} workLine={null} agentName={null} locale="en" t={t} />;
}

const sentence = () => screen.getByTestId("library-progress-sentence").textContent;

describe("the Sources progress band", () => {
  it("says one count in its sentence and its legend, and no percent", () => {
    render(<IntlProvider locale="en" messages={en}><Band /></IntlProvider>);
    expect(sentence()).toContain("2 of 6 sources have a wiki page");
    expect(screen.getByTestId("library-source-states-compiled").textContent).toContain("2");
    expect(screen.getByTestId("library-progress").textContent).not.toContain("%");
  });

  it("counts the changed sources as the legend does", () => {
    render(<IntlProvider locale="en" messages={en}><Band stale={1} /></IntlProvider>);
    expect(sentence()).toContain("2 of 6 sources have a current wiki page. 1 changed after the page was written");
    expect(screen.getByTestId("library-source-states-stale").textContent).toContain("1");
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
