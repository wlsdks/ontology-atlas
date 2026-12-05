import type {
  OrganizationReport,
  ReportBasis,
  ReportFinding,
  ReportHeard,
  ReportMeasureLine,
  ReportPull,
  ReportSide,
  ReportWritten,
  Retired,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import type { ReportMeasureWords } from './report-measure-words';

import { RELATION_OF_HOLD } from '../model/holding-marks';
import { REPORT_SECTIONS, type ReportSectionName } from '../model/report-sections';

/** Every word the report is written in; the page and the Markdown take the same ones. */
export interface ReportWords {
  title: (date: string) => string;
  /** `null` when the folder holds no claim to date the report by. */
  basis: (basis: ReportBasis) => string | null;
  sections: Record<ReportSectionName, string>;
  paper: string;
  practice: string;
  /** In place of an answer that is a speaker's own words. */
  answerWithheld: string;
  relationLabel: (says: string) => string;
  /** A literal answer as the screen shows it (a commitment's state is translated). */
  answerLabel: (says: string, answer: string) => string;
  /** Why an answer no longer stands, `null` where the screen has no word without a date. */
  retired: (retired: Retired) => string | null;
  said: (heard: ReportHeard) => string;
  seen: (heard: ReportHeard) => string;
  writtenMore: (count: number) => string;
  wantedBy: (names: string) => string;
  /** How many more want a goal only by saying so; `alone` when nobody is named before it. */
  wantedSpokenOnly: (count: number, alone: boolean) => string;
  due: (date: string) => string;
  daysLate: (count: number) => string;
  /** A goal's measure in words: its name, values, target and verdict. */
  measure: (line: ReportMeasureLine) => ReportMeasureWords;
}

/** A source's file name, as Sources shows it. */
export const fileName = (path: string) => path.split('/').pop() ?? path;

/** What a finding is about: its document and relation. */
const findingHead = (finding: Pick<ReportFinding, 'title' | 'says'>, words: Pick<ReportWords, 'relationLabel'>) =>
  `${finding.title} · ${words.relationLabel(finding.says)}`;

/** The words under one goal of a pulling pair: who wants it on paper, and how many more said so; empty when neither. */
function wantedWords(names: readonly { title: string }[], spokenOnly: number, words: Pick<ReportWords, 'wantedBy' | 'wantedSpokenOnly'>): string[] {
  return [
    ...(names.length > 0 ? [words.wantedBy(names.map((name) => name.title).join(', '))] : []),
    ...(spokenOnly > 0 ? [words.wantedSpokenOnly(spokenOnly, names.length === 0)] : []),
  ];
}

/** A side's answer as the report names it: the screen's words for it, or the withheld words in italics. */
function sideName(side: ReportSide, says: string, words: ReportWords): string {
  if (side.answer === null) return `_${words.answerWithheld}_`;
  const retired = side.retired ? words.retired(side.retired) : null;
  return [words.answerLabel(says, side.answer), ...(retired ? [retired] : [])].join(' · ');
}

/** When a written claim was made and, unless a spoken claim cites the same file, the file's name. */
const writtenAt = (written: { when: string; source: string | null }) =>
  written.source === null ? written.when : `${written.when} · ${fileName(written.source)}`;

/** The claims an answer or a measure rests on: each written one quoted with its day and file, the rest counted. */
interface Evidence {
  written: ReportWritten[];
  writtenMore: number;
  said: ReportHeard | null;
  seen: ReportHeard | null;
}

function evidenceLines(evidence: Evidence, words: ReportWords): string[] {
  const out: string[] = [];
  for (const written of evidence.written) {
    out.push('', ...written.quote.split('\n').map((line) => `> ${line}`), '>', `> ${writtenAt(written)}`);
  }
  const counted = [
    ...(evidence.writtenMore > 0 ? [words.writtenMore(evidence.writtenMore)] : []),
    ...(evidence.said ? [words.said(evidence.said)] : []),
    ...(evidence.seen ? [words.seen(evidence.seen)] : []),
  ];
  if (counted.length > 0) out.push('', ...counted.map((line) => `- ${line}`));
  return out;
}

function sideLines(side: ReportSide, says: string, label: string | null, words: ReportWords): string[] {
  const named = sideName(side, says, words);
  return ['', label ? `**${label}** · ${named}` : side.answer === null ? named : `**${named}**`, ...evidenceLines(side, words)];
}

/** A goal's measure: the goal and the measure's name, its values and target, the verdict, then what it rests on. */
function measureLines(line: ReportMeasureLine, words: ReportWords): string[] {
  const said = words.measure(line);
  const name = line.name === null ? `_${said.name}_` : said.name;
  return [
    '',
    `### ${line.goal.title} · ${name}`,
    '',
    [said.values, ...(said.target ? [said.target] : [])].join(' · '),
    '',
    said.verdict,
    ...evidenceLines(line, words),
  ];
}

function findingLines(finding: ReportFinding, withPaper: boolean, words: ReportWords): string[] {
  const out = ['', `### ${findingHead(finding, words)}`];
  if (withPaper) for (const side of finding.paper) out.push(...sideLines(side, finding.says, words.paper, words));
  for (const side of finding.practice) out.push(...sideLines(side, finding.says, withPaper ? words.practice : null, words));
  return out;
}

function pullLines(pull: ReportPull, words: ReportWords): string[] {
  const out = ['', `### ${pull.goal.title} ↔ ${pull.against.title}`, ''];
  for (const [goal, names, spokenOnly] of [
    [pull.goal, pull.wantedBy, pull.wantedBySpokenOnly],
    [pull.against, pull.againstWantedBy, pull.againstWantedBySpokenOnly],
  ] as const) {
    const wanted = wantedWords(names, spokenOnly, words);
    if (wanted.length > 0) out.push(`- ${[goal.title, ...wanted].join(' · ')}`);
  }
  return out.at(-1) === '' ? out.slice(0, -1) : out;
}

function sectionLines(report: OrganizationReport, section: ReportSectionName, words: ReportWords): string[] {
  switch (section) {
    case 'measures':
      return report.measures.flatMap((line) => measureLines(line, words));
    case 'paperAndPractice':
      return report.paperAndPractice.flatMap((finding) => findingLines(finding, true, words));
    case 'moreThanOneAnswer':
      return report.moreThanOneAnswer.flatMap((finding) => findingLines(finding, false, words));
    case 'heldByNoOne':
      return ['', ...report.heldByNoOne.map((holding) => `- ${holding.title} · ${words.relationLabel(RELATION_OF_HOLD[holding.hold])}`)];
    case 'goalsPull':
      return report.goalsPull.flatMap((pull) => pullLines(pull, words));
    case 'notKnown':
      return ['', ...report.notKnown.map((missing) => `- ${missing.title} · ${words.relationLabel(missing.says)}`)];
    case 'pastDue':
      return ['', ...report.pastDue.map((late) => `- ${[late.title, ...(late.promisedBy ? [late.promisedBy.title] : []), words.due(late.due), words.daysLate(late.daysLate)].join(' · ')}`)];
  }
}

/**
 * The report as Markdown, as the page shows it: the title with today's date, what it rests on,
 * then each section that holds anything, in the page's order. A written claim is a quote block
 * with its date and file name; a spoken or seen account is a count and its latest date, and
 * nothing names who spoke.
 */
export function organizationReportMarkdown(report: OrganizationReport, today: string, words: ReportWords): string {
  const basis = words.basis(report.basis);
  const out = [`# ${words.title(today)}`, ...(basis ? ['', basis] : [])];
  for (const section of REPORT_SECTIONS) {
    if (report[section].length === 0) continue;
    out.push('', `## ${words.sections[section]}`, ...sectionLines(report, section, words));
  }
  return `${out.join('\n')}\n`;
}
