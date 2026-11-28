import { act, fireEvent, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addressOf, renderInAppRouter } from "@/tests/helpers/app-router";
import enMessages from "../../../../messages/en.json";
import { LocaleSwitch } from "./LocaleSwitch";

// Inside the installed app the switch is a router move; in a plain browser it is a page load.
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", () => ({
  isTauriVaultRuntime: () => true,
}));

function renderSwitch(address: string, props: Parameters<typeof LocaleSwitch>[0] = {}) {
  return renderInAppRouter(
    <IntlProvider locale="en" messages={enMessages}>
      <LocaleSwitch {...props} />
    </IntlProvider>,
    { address },
  );
}

describe("LocaleSwitch", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("replaces only the locale while keeping the current review state", async () => {
    const { router, history } = await renderSwitch("/en/architecture/?tab=freshness&tag=a&tag=b#recent");
    const entries = history.length;

    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "KO 한국어" }));
    });

    expect(addressOf(router)).toBe("/ko/architecture/?tab=freshness&tag=a&tag=b#recent");
    // The other language replaces the entry, so Back does not return to the same screen in the old one.
    expect(history.length).toBe(entries);
    expect(window.localStorage.getItem("ontology-atlas:locale")).toBe("ko");
  });

  it("reports the target locale before navigation so the host can preserve focus continuity", async () => {
    const seen: string[] = [];
    const { router } = await renderSwitch("/en/library/", {
      onSwitchStart: (next) => seen.push(`${next} at ${addressOf(router)}`),
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "KO 한국어" }));
    });

    expect(seen).toEqual(["ko at /en/library/"]);
  });

  it("skips locales that have no registered name", async () => {
    await renderSwitch("/en/", { locales: ["en", "ko", "fr"] });
    expect(screen.getAllByRole("radio").map((node) => node.textContent)).toEqual(["EN", "KO"]);
  });
});
