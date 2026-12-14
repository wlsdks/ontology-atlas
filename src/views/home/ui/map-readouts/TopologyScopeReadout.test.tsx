import { render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";
import ko from "../../../../../messages/ko.json";
import type { MapEvidence } from "@/features/vault-ontology";
import { FLAT_LINE_BITS, type DependencyCensus } from "@/widgets/ontology-map";
import { TopologyFlatKey, TopologyScopeReadout } from "./TopologyScopeReadout";

const LEANING: DependencyCensus = { dependencies: 57, betweenDomains: 13, directedPairs: 5 };
const NONE: DependencyCensus = { dependencies: 0, betweenDomains: 0, directedPairs: 0 };

const view = (total: number | null, members: number | null, synthetic = false, locale = "en", census = LEANING) => (
  <IntlProvider locale={locale} messages={locale === "ko" ? ko : en}>
    <TopologyScopeReadout total={total} members={members} synthetic={synthetic} readCensus={() => census} />
  </IntlProvider>
);

describe("map scope readout", () => {
  it("reports model membership and updates when the scope changes", () => {
    const { rerender } = render(view(125, 125));
    expect(screen.getByTestId("topology-scope-readout")).toHaveAttribute("data-scope-concepts", "125");
    rerender(view(125, 24));
    expect(screen.getByTestId("topology-scope-readout")).toHaveAttribute("data-scope-concepts", "24");
    expect(screen.getByTestId("topology-scope-readout")).toHaveAttribute("data-total-concepts", "125");
    rerender(view(125, 125));
    expect(screen.getByTestId("topology-scope-readout")).toHaveAttribute("data-scope-concepts", "125");
  });

  it("states the whole map's dependencies and those between domains, not its concept count", () => {
    render(view(84, 84));
    const line = screen.getByTestId("topology-scope-readout");
    expect(line).toHaveTextContent("Whole map · 57 dependencies, 13 between domains");
    expect(line).toHaveAttribute("data-dependencies", "57");
    expect(line).toHaveAttribute("data-between-domains", "13");
    expect(line.textContent).not.toContain("84");
  });

  it("says one dependency in the singular", () => {
    render(view(4, 4, false, "en", { dependencies: 1, betweenDomains: 1, directedPairs: 1 }));
    expect(screen.getByTestId("topology-scope-readout")).toHaveTextContent("Whole map · 1 dependency, 1 between domains");
  });

  it.each([["en", "Whole map · no dependency recorded yet"], ["ko", "전체 지도 · 아직 기록된 의존 없음"]] as const)(
    "says in %s that a folder with no dependency has none recorded yet", (locale, text) => {
      render(view(12, 12, false, locale, NONE));
      expect(screen.getByTestId("topology-scope-readout")).toHaveTextContent(text);
    },
  );

  it.each([[125, 24, false], [10000, 10000, true]] as const)(
    "rolls up no dependencies for total=%s, members=%s, synthetic=%s, which never show them", (total, members, synthetic) => {
      const readCensus = vi.fn(() => LEANING);
      render(
        <IntlProvider locale="en" messages={en}>
          <TopologyScopeReadout total={total} members={members} synthetic={synthetic} readCensus={readCensus} />
        </IntlProvider>,
      );
      expect(screen.getByTestId("topology-scope-readout")).toBeInTheDocument();
      expect(readCensus).not.toHaveBeenCalled();
    },
  );

  it("keeps a scoped realm's concept count", () => {
    render(view(125, 24));
    const line = screen.getByTestId("topology-scope-readout");
    expect(line.textContent).toContain("24");
    expect(line).not.toHaveAttribute("data-dependencies");
  });

  it.each([[null, null], [0, 0], [125, null], [125, 0], [125, 126]] as const)(
    "does not make a scope claim for total=%s and members=%s", (total, members) => {
      render(view(total, members));
      expect(screen.queryByTestId("topology-scope-readout")).not.toBeInTheDocument();
    },
  );

  it.each(["en", "ko"])("identifies a synthetic fixture in %s without changing its count", locale => {
    render(view(10000, 10000, true, locale));
    const line = screen.getByTestId("topology-scope-readout");
    expect(line).toHaveAttribute("data-synthetic", "true");
    expect(line).toHaveAttribute("data-total-concepts", "10000");
    expect(line.textContent).toContain("10,000");
    expect(line).toHaveClass("pointer-events-none");
  });
});

describe("map key at rest", () => {
  const evidence: MapEvidence = { availability: "measured", states: new Map(), movedPaths: new Map(), stalePaths: new Map() };
  const key = (lineKinds: number, links: { shown: number; total: number } | null, locale = "en") => (
    <IntlProvider locale={locale} messages={locale === "ko" ? ko : en}>
      <TopologyFlatKey evidence={evidence} selected={false} lineKinds={lineKinds} links={links} />
    </IntlProvider>
  );
  const lineEntry = () => document.querySelector('[data-key-shape="rest"]');

  it("names the resting lines' direction and width when every pair is drawn", () => {
    render(key(FLAT_LINE_BITS.rest, { shown: 5, total: 5 }));
    expect(lineEntry()).toHaveTextContent("Depends on · wider means more dependencies");
  });

  it.each([["en", "Whole map · 57 dependencies, 13 between domains, drawn as the 8 widest of 22 domain pairs"], ["ko", "전체 지도 · 의존 57개, 그중 도메인 사이 13개 · 도메인 쌍 22개 중 굵은 8개를 그렸어요"]] as const)(
    "keeps the key to one sentence and says in %s, in the corner, how many lines the budget draws", (locale, text) => {
      render(
        <IntlProvider locale={locale} messages={locale === "ko" ? ko : en}>
          <TopologyFlatKey evidence={evidence} selected={false} lineKinds={FLAT_LINE_BITS.rest} links={{ shown: 8, total: 22 }} />
          <TopologyScopeReadout total={84} members={84} synthetic={false} readCensus={() => LEANING} />
        </IntlProvider>,
      );
      expect(lineEntry()).toHaveTextContent(locale === "ko" ? /^의존 · 굵을수록 의존이 많음$/ : /^Depends on · wider means more dependencies$/);
      expect(screen.getByTestId("topology-scope-readout")).toHaveTextContent(text);
    },
  );

  it("drops the drawn part of the corner once the key leaves", () => {
    const { unmount } = render(
      <IntlProvider locale="en" messages={en}>
        <TopologyFlatKey evidence={evidence} selected={false} lineKinds={FLAT_LINE_BITS.rest} links={{ shown: 8, total: 22 }} />
      </IntlProvider>,
    );
    unmount();
    render(view(84, 84));
    expect(screen.getByTestId("topology-scope-readout")).toHaveTextContent(/^Whole map · 57 dependencies, 13 between domains$/);
  });

  it("drops the line entry when no resting line is drawn", () => {
    render(key(0, { shown: 0, total: 0 }));
    expect(lineEntry()).toBeNull();
    expect(screen.getByTestId("topology-flat-key")).toHaveTextContent("Capability");
  });
});

describe("map key under a selection", () => {
  const evidence: MapEvidence = { availability: "measured", states: new Map(), movedPaths: new Map(), stalePaths: new Map() };
  const key = (lineKinds: number) => (
    <IntlProvider locale="en" messages={en}>
      <TopologyFlatKey evidence={evidence} selected lineKinds={lineKinds} links={null} />
    </IntlProvider>
  );
  const shapes = () => [...document.querySelectorAll("[data-key-shape]")].map((entry) => entry.getAttribute("data-key-shape"));

  it("names the impact's indirect lines after the direct ones while the map draws them", () => {
    render(key(FLAT_LINE_BITS.needs | FLAT_LINE_BITS.neededBy | FLAT_LINE_BITS.indirect));
    expect(shapes()).toEqual(["needs", "neededBy", "indirect"]);
    expect(document.querySelector('[data-key-shape="indirect"]')).toHaveTextContent("Used by, indirectly");
  });

  it("leaves the indirect entry out while no impact line draws", () => {
    render(key(FLAT_LINE_BITS.needs | FLAT_LINE_BITS.neededBy));
    expect(shapes()).toEqual(["needs", "neededBy"]);
  });
});
