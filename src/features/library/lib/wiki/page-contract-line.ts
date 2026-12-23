import { WIKI_DIR, WIKI_SECTION_ORDER } from "@/shared/lib/library/wiki-page-schema";

/** The folder's own page template, there only once a turn or a person made it. */
export const WIKI_TEMPLATE_SLUG = `${WIKI_DIR}/_template`;

const SECTIONS = WIKI_SECTION_ORDER.map((section) => `\`## ${section}\``).join(", ");

/** The page's shape as a request states it: the folder's own template when it holds one, else the sections themselves. */
export function pageContractLine(language: "ko" | "en", hasTemplate: boolean): string {
  if (language === "ko") {
    return hasTemplate ? `서식(\`${WIKI_TEMPLATE_SLUG}.md\`)을 지켜.` : `구획 다섯 개(${SECTIONS})를 이 순서로 지켜.`;
  }
  return hasTemplate
    ? `Keep the page contract (\`${WIKI_TEMPLATE_SLUG}.md\`).`
    : `Keep the five sections in this order: ${SECTIONS}.`;
}
