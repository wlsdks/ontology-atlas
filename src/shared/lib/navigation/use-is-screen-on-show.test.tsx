import { act, render, screen } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, describe, expect, it } from "vitest";

import { beginMapNavigation, cancelMapNavigation } from "./map-navigation-pending";
import { useIsScreenOnShow } from "./use-is-screen-on-show";

afterEach(() => cancelMapNavigation());

/**
 * The Library and the map under a router as the app builds them, with the map's load held open, as
 * a route whose code is still arriving holds it: the Library stays mounted after the router names
 * the map. Each screen hands out the reader it holds.
 */
async function mountLibrary() {
  const readers: { library?: () => boolean; map?: () => boolean } = {};
  let releaseMap = () => {};
  const mapArrives = new Promise<void>((resolve) => { releaseMap = resolve; });
  const root = createRootRoute();
  const library = createRoute({
    getParentRoute: () => root,
    path: "$locale/library",
    component: function Library() {
      readers.library = useIsScreenOnShow();
      return <p>library</p>;
    },
  });
  const map = createRoute({
    getParentRoute: () => root,
    path: "$locale/topology",
    loader: () => mapArrives,
    component: function Map() {
      readers.map = useIsScreenOnShow();
      return <p>map</p>;
    },
  });
  const router = createRouter({
    routeTree: root.addChildren([library, map]),
    history: createMemoryHistory({ initialEntries: ["/en/library/"] }),
    trailingSlash: "always",
  });
  await act(async () => {
    render(<RouterProvider router={router} />);
  });
  return { router, readers, releaseMap };
}

describe("useIsScreenOnShow", () => {
  it("answers no while the router names the next screen and the one being left is still mounted", async () => {
    const { router, readers, releaseMap } = await mountLibrary();
    expect(readers.library!()).toBe(true);

    await act(async () => {
      void router.navigate({ to: "/$locale/topology/", params: { locale: "en" } });
    });
    expect(screen.getByText("library"), "the map's load is held, so the Library stays").toBeTruthy();
    expect(readers.library!()).toBe(false);

    await act(async () => releaseMap());
    expect(screen.getByText("map")).toBeTruthy();
    expect(readers.map!()).toBe(true);
  });

  it("answers no while a Map press holds this screen under its cover, and only for the screen it leaves", async () => {
    const { readers } = await mountLibrary();
    act(() => { beginMapNavigation(() => {}, "/git/?view=log"); });
    expect(readers.library!(), "a Map press from another screen does not leave this one").toBe(true);
    act(() => cancelMapNavigation());

    act(() => { beginMapNavigation(() => {}, "/library/?segment=wiki"); });
    expect(readers.library!()).toBe(false);
    act(() => cancelMapNavigation());
    expect(readers.library!()).toBe(true);
  });
});
