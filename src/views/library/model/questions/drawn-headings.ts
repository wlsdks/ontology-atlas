/** A heading of a text only the page holds, read back from where the reader drew it. */
export interface DrawnHeading {
  depth: number;
  text: string;
  slug: string;
}

export const NO_HEADINGS: DrawnHeading[] = [];

export function drawnHeadings(body: HTMLElement | null): DrawnHeading[] {
  return [...(body?.querySelectorAll<HTMLElement>("h2[id], h3[id]") ?? [])].map((heading) => ({
    depth: heading.tagName === "H2" ? 2 : 3,
    text: heading.textContent?.trim() ?? "",
    slug: heading.id,
  }));
}
