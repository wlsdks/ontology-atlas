import { describe, expect, it } from "vitest";
import { buildDocsVaultPopoutHtml, standaloneArticle } from "./popout-template";

describe("buildDocsVaultPopoutHtml", () => {
  it("escapes the title when composing the HTML document", () => {
    const html = buildDocsVaultPopoutHtml(
      `로그인 < script > "spec"`,
      `<article>본문</article>`,
    );
    expect(html).toContain(
      "<title>로그인 &lt; script &gt; &quot;spec&quot;</title>",
    );
    // The caller hands over already-safe HTML.
    expect(html).toContain("<article>본문</article>");
  });

  it("is self-contained with DOCTYPE, lang ko, utf-8 and viewport", () => {
    const html = buildDocsVaultPopoutHtml("a", "<p>x</p>");
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain('<html lang="ko">');
    expect(html).toContain('<meta charset="utf-8" />');
    expect(html).toContain("width=device-width,initial-scale=1");
  });

  it("uses no var(--...) tokens that a standalone document cannot resolve", () => {
    // Standalone HTML has no `:root` tokens, so `var()` would not resolve.
    const html = buildDocsVaultPopoutHtml("a", "<p>x</p>");
    expect(html).not.toMatch(/var\(--/);
  });

  it("hides host page buttons with display none", () => {
    const html = buildDocsVaultPopoutHtml("a", "<button>x</button>");
    expect(html).toContain("button { display: none; }");
  });
});

describe("standaloneArticle", () => {
  const article = (html: string) => {
    const element = document.createElement("article");
    element.innerHTML = html;
    return element;
  };

  it("starts with the page's name, and keeps only the links that work outside the app", () => {
    const page = article('<p><a href="/ko/docs/?slug=a">Orders</a> <a href="https://example.com/">site</a> <a href="#part">part</a></p>');
    expect(standaloneArticle(page, "Payment & refunds")).toBe(
      '<article><h1>Payment &amp; refunds</h1><p>Orders <a href="https://example.com/">site</a> <a href="#part">part</a></p></article>',
    );
    expect(page.querySelectorAll("a")).toHaveLength(3);
  });

  it("adds no second name to a text that draws its own", () => {
    expect(standaloneArticle(article("<h1>Payment</h1>"), "Payment")).toBe("<article><h1>Payment</h1></article>");
  });
});
