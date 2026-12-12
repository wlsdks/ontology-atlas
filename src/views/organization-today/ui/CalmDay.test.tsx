import { cleanup, render, screen, within } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { OrganizationToday, TodayPromise } from "@/shared/lib/vault-folder/native-vault/tauri-organization";

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
import enMessages from "../../../../messages/en.json";
import { CalmDay } from "./TodaySections";
import { useTodayWords } from "./today-words";

afterEach(cleanup);

const seat = { slug: "organization/roles/engineer", title: "Engineer" };
const promise = (slug: string, title: string, due: string, daysUntil: number): TodayPromise => ({
  commitment: { slug, title }, from: [seat], to: [{ slug: "organization/roles/finance", title: "Finance" }],
  due, state: null, daysLate: null, daysUntil, mine: "give",
});
const ahead = [
  promise("organization/commitments/pilot", "Pilot report", "2026-12-14", 2),
  promise("organization/commitments/today", "Ledger access", "2026-12-12", 0),
];
const calmToday = {
  today: "2026-12-12", seat, risks: [], promises: ahead,
  new: { since: null, fromFirstRead: false, answers: [], total: 0, everyAnswerNew: false },
  toAsk: { questions: [], total: 0, bySeat: [] }, draftsWaiting: [], sourcesUnread: [],
  calm: { nextDays: ahead },
} as OrganizationToday;

function Calm({ today }: { today: OrganizationToday }) {
  return <CalmDay today={today} words={useTodayWords()} />;
}

describe("a calm day on Today", () => {
  it("says so in one sentence, then shows today and the five days after it, each promise under its day", () => {
    render(
      <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
        <Calm today={calmToday} />
      </IntlProvider>,
    );
    expect(screen.getByRole("heading", { level: 2, name: enMessages.organization.today.calm.sentence })).toBeInTheDocument();
    const days = within(screen.getByRole("list", { name: enMessages.organization.today.calm.nextDays })).getAllByRole("listitem");
    expect(days.map((day) => day.getAttribute("data-day"))).toEqual(["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]);
    expect(within(days[0]!).getByRole("link")).toHaveTextContent(/^Ledger access/);
    expect(within(days[2]!).getByRole("link")).toHaveTextContent(/^Pilot report/);
    expect(within(days[2]!).getByRole("link")).toHaveAttribute("href", expect.stringContaining("document=organization%2Fcommitments%2Fpilot"));
    for (const index of [1, 3, 4, 5]) expect(within(days[index]!).queryByRole("link")).toBeNull();
  });
});
