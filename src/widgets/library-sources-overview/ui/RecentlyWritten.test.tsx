import { render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { expect, it } from "vitest";

import en from "../../../../messages/en.json";
import { selectRecentPages } from "../model/recent-pages";
import { RecentlyWritten } from "./RecentlyWritten";

function Recent({ count }: { count: number }) {
  const pages = Array.from({ length: count }, (_, i) => ({ slug: `wiki/${i}`, title: `Page ${i}`, sourcePaths: [], createdBy: null, compiledAt: "2026-11-20" }));
  return <RecentlyWritten recent={selectRecentPages(pages, 30_000)} dayText={() => "Today"} sourceExists={() => true} onOpenPage={() => {}}
    firstStep="Write" needsAgent={false} reserve t={useTranslations("library")} />;
}

it("says how many pages it shows only when it leaves some out", () => {
  const { rerender } = render(<IntlProvider locale="en" messages={en}><Recent count={6} /></IntlProvider>);
  expect(screen.getAllByTestId("sources-recent-row")).toHaveLength(5);
  expect(screen.getByTestId("sources-recent")).toHaveTextContent("5 of 6");
  rerender(<IntlProvider locale="en" messages={en}><Recent count={5} /></IntlProvider>);
  expect(screen.getByTestId("sources-recent")).not.toHaveTextContent("of 5");
});
