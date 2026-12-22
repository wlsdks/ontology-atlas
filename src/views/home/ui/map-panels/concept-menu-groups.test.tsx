import { renderHook } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import enMessages from "../../../../../messages/en.json";
import { conceptMenuGroups } from "./concept-menu-groups";

const HERE = { to: "/$locale/topology/", search: {} } as never;

function labelsOf(acts: Partial<Parameters<typeof conceptMenuGroups>[1]>, documented = true) {
  const { result } = renderHook(
    () =>
      conceptMenuGroups(
        { documentAddress: documented ? HERE : null, mentionDocumentAddress: documented ? null : HERE, meaningEditAddress: documented ? HERE : null },
        { openFullDetail: vi.fn(), enterRealm: vi.fn(), createLinked: vi.fn(), edit: vi.fn(), askAgent: vi.fn(), copyHandoff: vi.fn(), findPath: vi.fn(), ...acts },
        useTranslations("topology"),
        useTranslations("conceptPanel.edit"),
      ),
    { wrapper: ({ children }) => <IntlProvider locale="en" messages={enMessages}>{children}</IntlProvider> },
  );
  return result.current.map((group) => group.map((item) => item.label));
}

describe("conceptMenuGroups", () => {
  it("offers what the concept's panel offers, under the panel's own names", () => {
    const panel = enMessages.topology.nodeDatasheet;
    const { rename, describe: about, delete: remove } = enMessages.conceptPanel.edit;
    expect(labelsOf({})).toEqual([
      [panel.actionDocument, panel.openFullDetail, enMessages.topology.realm.enterAction],
      [panel.actionEditRelations, panel.actionCreateLinked, rename, about, remove],
      [panel.actionAskAgent, panel.actionCopyHandoff, panel.actionPath],
    ]);
  });

  it("draws no row for an act the concept cannot take", () => {
    const panel = enMessages.topology.nodeDatasheet;
    expect(labelsOf({ enterRealm: null, createLinked: null, edit: null, copyHandoff: null }, false)).toEqual([
      [panel.actionMentionDocument, panel.openFullDetail],
      [],
      [panel.actionAskAgent, panel.actionPath],
    ]);
  });
});
