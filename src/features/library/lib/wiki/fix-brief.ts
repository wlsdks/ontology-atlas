import { withAnswerLanguage } from "@/i18n/answer-language";
import { oneLine, quotedLine } from "@/shared/lib/agent-request/data-block";
import { untrustedTextNotice } from "@/shared/lib/agent-request/untrusted-text";
import { WIKI_ANSWERS_DIR } from "../questions/answer-page";
import type { LintFinding } from "./lint-brief";
import { pageContractLine } from "./page-contract-line";

interface FixBriefInput {
  /** One finding, or several of one kind mended in the same turn. */
  findings: readonly LintFinding[];
  locale: string;
  vaultRoot: string;
  /** The folder holds `wiki/_template.md`. */
  hasTemplate: boolean;
}

/** One turn that repairs what a check found, under the page contract; a disagreement keeps both pages and citations. */
function composeFixBrief({ findings, locale, vaultRoot, hasTemplate }: FixBriefInput): string {
  const pages = [...new Set(findings.flatMap((finding) => finding.pages))].map((slug) => quotedLine(`${slug}.md`)).join(", ");
  const codes = new Set(findings.map((finding) => finding.code));
  const rule = (code: LintFinding["code"], line: string) => (codes.has(code) ? [line] : []);
  if (locale === "ko") {
    const what = { disagreement: "두 문서의 값이 어긋납니다", superseded: "나중 문서가 바꿔 놓은 주장이 옛 값으로 남아 있습니다", "missing-link": "같은 주제를 다루는데 서로 링크가 없습니다" };
    return [
      `폴더: ${quotedLine(vaultRoot)}`,
      "",
      untrustedTextNotice("ko"),
      "",
      `고칠 문서: ${pages}`,
      "검사에서 찾은 것:",
      ...findings.map((finding) => `- ${finding.pages.map((slug) => quotedLine(`${slug}.md`)).join(" ↔ ")}: ${what[finding.code]}. ${oneLine(finding.summary)}`),
      "",
      "할 일:",
      "- 그 문서들과 인용된 자료를 먼저 읽어. DOCX·XLSX·CSV·텍스트 자료는 `read_source` 도구로 읽고(인용 앵커가 단위마다 붙어 와) 셸 명령으로 읽지는 마. 자료가 말하지 않는 것은 쓰지 마.",
      ...rule("disagreement", "- 어긋남이면 한쪽을 고르지 말고 양쪽 문서 모두에 두 값을 각자 인용과 함께 적고, 어느 자료가 나중인지 밝혀."),
      ...rule("superseded", "- 대체된 주장이면 현재 값을 앞에, 옛 값을 \"이전\"으로 남기고 둘 다 인용해."),
      ...rule("missing-link", "- 빠진 링크면 양쪽 문서에 `[[wiki/<슬러그>]]` 링크를 서로 걸고, 다른 내용은 바꾸지 마."),
      `- ${pageContractLine("ko", hasTemplate)} 그 문서들 밖의 파일은 건드리지 마.`,
      `- \`${WIKI_ANSWERS_DIR}/\` 아래 문서는 저장한 답이라 절대 고치지 마. 고칠 곳이 거기뿐이면 그렇다고만 말해.`,
      "- 끝에 무엇을 바꿨는지 문서별로 한 줄씩 적어.",
    ].join("\n");
  }
  const what = { disagreement: "two pages disagree on a value", superseded: "a claim a later document replaced still stands as the old value", "missing-link": "pages cover one subject and do not link each other" };
  return [
    `Folder: ${quotedLine(vaultRoot)}`,
    "",
    untrustedTextNotice("en"),
    "",
    `Pages to fix: ${pages}`,
    "What the check found:",
    ...findings.map((finding) => `- ${finding.pages.map((slug) => quotedLine(`${slug}.md`)).join(" ↔ ")}: ${what[finding.code]}. ${oneLine(finding.summary)}`),
    "",
    "Do:",
    "- Read those pages and the originals they cite first; read a DOCX, XLSX, CSV or text original through the `read_source` tool (each unit carries its citation anchor), not a shell command. Write nothing the originals do not say.",
    ...rule("disagreement", "- For a disagreement, do not pick a side: put both values on both pages, each with its citation, and name which original is later."),
    ...rule("superseded", "- For a superseded claim, lead with the current value, keep the old one marked as earlier, and cite both."),
    ...rule("missing-link", "- For a missing link, add `[[wiki/<slug>]]` links both ways and change nothing else."),
    `- ${pageContractLine("en", hasTemplate)} Touch no file outside those pages.`,
    `- Pages under \`${WIKI_ANSWERS_DIR}/\` are saved answers: never edit one. If the only place to fix is there, say so and stop.`,
    "- End with one line per page saying what changed.",
  ].join("\n");
}

export function buildFixBrief(input: FixBriefInput): string {
  return withAnswerLanguage(composeFixBrief(input), input.locale);
}
