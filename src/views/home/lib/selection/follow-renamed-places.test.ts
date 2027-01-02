import { expect, it } from "vitest";

import { followRenamedPlaces } from "./follow-renamed-places";

const renamedTo = (slug: string) => (slug === "capability:cart" ? "capability:basket" : null);
const places = { selectedSlug: "capability:pay", expandedParents: ["domain:order"], realmSlug: null, pathSourceSlug: null, pathTargetSlug: null };

it("calls a renamed concept by its new id wherever the address names it", () => {
  expect(followRenamedPlaces({
    selectedSlug: "capability:cart", expandedParents: ["domain:order", "capability:cart"], realmSlug: "capability:cart", pathSourceSlug: "capability:pay", pathTargetSlug: "capability:cart",
  }, renamedTo)).toEqual({
    selectedSlug: "capability:basket", expandedParents: ["domain:order", "capability:basket"], realmSlug: "capability:basket", pathSourceSlug: "capability:pay", pathTargetSlug: "capability:basket",
  });
});

it("leaves an address that names no renamed concept alone", () => {
  expect(followRenamedPlaces(places, renamedTo)).toBeNull();
});
