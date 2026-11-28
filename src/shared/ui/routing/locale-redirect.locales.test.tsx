import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { bootScriptFor } from "../../../../scripts/vite/atlas-index-html";
import { rootRedirectScript } from "../../../../scripts/web/site/root-redirect-script";
import { LocaleRedirect } from "./locale-redirect";

const replace = vi.fn();
const original = window.location;
const LOCALES = ["en", "ko", "ja", "zh"];

function setLanguages(languages: string[]) {
  Object.defineProperty(window.navigator, "languages", { value: languages, configurable: true });
}

/** What the browser runs at `/`: the boot script picks the language of the window, the root script turns it into an address. */
function openRoot() {
  new Function(bootScriptFor(LOCALES))();
  new Function(rootRedirectScript())();
}

beforeEach(() => {
  Object.defineProperty(window, "location", {
    value: { pathname: "/", search: "?p=1", hash: "#x", replace },
    configurable: true,
  });
  window.localStorage.clear();
});

afterEach(() => {
  Object.defineProperty(window, "location", { value: original, configurable: true });
  replace.mockClear();
});

describe("the root address across four locales", () => {
  it("sends a Japanese browser to /ja/ and keeps the query and hash", () => {
    setLanguages(["ja-JP", "en"]);
    openRoot();
    expect(replace).toHaveBeenCalledWith("/ja/?p=1#x");
  });

  it("sends a Simplified Chinese browser to /zh/", () => {
    setLanguages(["zh-CN"]);
    openRoot();
    expect(replace).toHaveBeenCalledWith("/zh/?p=1#x");
  });

  it("sends a Traditional Chinese browser to /en/", () => {
    setLanguages(["zh-TW", "en-US"]);
    openRoot();
    expect(replace).toHaveBeenCalledWith("/en/?p=1#x");
  });

  it("lets a stored choice win", () => {
    window.localStorage.setItem("ontology-atlas:locale", "ko");
    setLanguages(["ja-JP"]);
    openRoot();
    expect(replace).toHaveBeenCalledWith("/ko/?p=1#x");
  });

  it("offers one raw anchor per locale to a visitor whose browser runs no script", () => {
    render(<LocaleRedirect />);
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/en/", "/ko/", "/ja/", "/zh/"]);
  });
});
