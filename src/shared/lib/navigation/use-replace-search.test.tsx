import { act, render } from "@testing-library/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { expect, it } from "vitest";

import { useReplaceSearch } from "./use-replace-search";

interface DocumentSearch { slug?: string }

it("leaves a way back to the document read before, and none for an address written in place", async () => {
  let write!: ReturnType<typeof useReplaceSearch<DocumentSearch>>;
  const root = createRootRoute();
  const docs = createRoute({
    getParentRoute: () => root,
    path: "docs",
    validateSearch: (search): DocumentSearch => ({ slug: typeof search.slug === "string" ? search.slug : undefined }),
    component: function Docs() {
      write = useReplaceSearch<DocumentSearch>();
      return null;
    },
  });
  const router = createRouter({ routeTree: root.addChildren([docs]), history: createMemoryHistory({ initialEntries: ["/docs/"] }), trailingSlash: "always" });
  await act(async () => { render(<RouterProvider router={router} />); });
  const slug = () => new URLSearchParams(router.state.location.searchStr).get("slug");

  await act(() => write(() => ({ slug: "first" })));
  expect(router.history.length).toBe(1);
  await act(() => write(() => ({ slug: "second" }), { addsHistoryEntry: true }));
  expect(slug()).toBe("second");
  await act(async () => { router.history.back(); });
  expect(slug()).toBe("first");
});
