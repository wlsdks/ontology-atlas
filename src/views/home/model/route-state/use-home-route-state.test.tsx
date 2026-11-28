import { act, render } from "@testing-library/react";
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { parseSearch, stringifySearch } from "@/shared/lib/navigation/atlas-search";
import { setRouterHistory } from "@/shared/lib/navigation/history-write-guard";
import { homeSearch } from "@/shared/lib/navigation/screen-searches";
import type { HomeRouteState } from "./url-state";
import { useHomeRouteState } from "./use-home-route-state";

function currentUrl() {
  return `${window.location.pathname}${window.location.search}`;
}

interface Probe {
  /** Every state the map rendered, in order. */
  renders: HomeRouteState[];
  update: ReturnType<typeof useHomeRouteState>[1];
  /** Sets state of the screen's own in the same event, as a panel that closes beside its address write does. */
  closePanel: () => void;
}

let destroy: (() => void) | null = null;

afterEach(() => {
  destroy?.();
  destroy = null;
});

/** The map's route under a router as the app builds it: text queries, trailing slashes, and the guard writing its history. */
async function mountMap(address: string): Promise<Probe> {
  window.history.replaceState({}, "", address);
  const probe = { renders: [] } as unknown as Probe;
  const root = createRootRoute();
  const map = createRoute({
    getParentRoute: () => root,
    path: "$locale/topology",
    validateSearch: homeSearch,
    component: function Map() {
      const [state, update] = useHomeRouteState(map.useSearch());
      const [, setPanelOpen] = useState(true);
      probe.renders.push(state);
      probe.update = update;
      probe.closePanel = () => setPanelOpen(false);
      return null;
    },
  });
  const history = createBrowserHistory();
  const router = createRouter({
    routeTree: root.addChildren([map]),
    history,
    parseSearch,
    stringifySearch,
    trailingSlash: "always",
  });
  setRouterHistory(router.history);
  destroy = () => {
    setRouterHistory(null);
    history.destroy();
  };
  await act(async () => {
    render(<RouterProvider router={router} />);
  });
  return probe;
}

/** What the last render showed. */
const shown = (probe: Probe) => probe.renders[probe.renders.length - 1]!;

describe("useHomeRouteState history contract", () => {
  /**
   * Normalisation effects resolving to the same URL must not push, or the first Back changes
   * nothing.
   */
  it("adds no history entry when the resulting URL is unchanged", async () => {
    const probe = await mountMap("/ko/topology/?p=ontology-atlas");
    const before = window.history.length;

    await act(async () => {
      probe.update((current) => current);
    });

    expect(window.history.length).toBe(before);
    expect(currentUrl()).toBe("/ko/topology/?p=ontology-atlas");
  });

  it("pushes exactly one entry for an update that changes the URL", async () => {
    const probe = await mountMap("/ko/topology/?p=ontology-atlas");
    const before = window.history.length;

    await act(async () => {
      probe.update({ selectedSlug: "docs-vault" });
    });

    expect(window.history.length).toBe(before + 1);
    expect(currentUrl()).toContain("p=docs-vault");
    expect(shown(probe).selectedSlug).toBe("docs-vault");
  });

  it("the replace option overwrites the current entry for deep-link normalization", async () => {
    const probe = await mountMap("/ko/topology/?p=ontology-atlas");
    const before = window.history.length;

    await act(async () => {
      probe.update({ selectedSlug: "docs-vault" }, { replace: true });
    });

    expect(window.history.length).toBe(before);
    expect(currentUrl()).toContain("p=docs-vault");
  });

  it("builds two updates in one event on each other", async () => {
    const probe = await mountMap("/ko/topology/?workbench=create");

    await act(async () => {
      probe.update({ selectedSlug: "domain:orders" });
      probe.update({ createNodeIntent: false });
    });

    expect(currentUrl()).toBe("/ko/topology/?p=domain%3Aorders");
  });

  /**
   * The router hands a written query back in a transition, after the state set in the same event
   * has rendered. A panel closed beside its address write must not render with the old query, or
   * the effect that opens it on that query reopens it.
   */
  it("never renders the old query after its own write, before the router hands the new one back", async () => {
    const probe = await mountMap("/ko/topology/?p=domain%3Aorders&workbench=create");
    expect(shown(probe).createNodeIntent).toBe(true);
    const written = probe.renders.length;

    act(() => {
      probe.update((current) => ({ ...current, createNodeIntent: false }));
      probe.closePanel();
    });
    expect(probe.renders.length).toBeGreaterThan(written);
    await act(async () => undefined);

    expect(currentUrl()).toBe("/ko/topology/?p=domain%3Aorders");
    expect(probe.renders.slice(written).map((state) => state.createNodeIntent)).not.toContain(true);
    expect(shown(probe).selectedSlug).toBe("domain:orders");
  });

  it("shows the committed query once the router's location names another screen", async () => {
    const probe = await mountMap("/ko/topology/?workbench=create");

    act(() => {
      probe.update({ createNodeIntent: false });
      // The rail moved the window to the next screen before the router unmounted this one.
      window.history.pushState({}, "", "/ko/library/?tab=ontology");
      probe.closePanel();
    });

    expect(shown(probe).createNodeIntent).toBe(true);
  });

  it("closing the chat removes the whole-graph request from the current address", async () => {
    const probe = await mountMap("/ko/topology/?ask=business-flow&via=insights%3Aflow");
    expect(shown(probe).askBusinessFlow).toBe(true);

    await act(async () => {
      probe.update({ askIntent: null, askBusinessFlow: false }, { replace: true });
    });

    expect(currentUrl()).toBe("/ko/topology/?via=insights%3Aflow");
  });
});
