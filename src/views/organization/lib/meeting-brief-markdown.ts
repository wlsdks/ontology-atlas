import type {
  MeetingBrief,
  MeetingPromise,
  MeetingRef,
  MeetingSettleWhy,
  MeetingSide,
  OverviewClaim,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

export interface MeetingBriefWords {
  heading: string;
  titleOf: (slug: string) => string;
  relationLabel: (says: string) => string;
  /** A literal answer as the screen shows it (a commitment's state is translated). */
  answerLabel: (says: string, answer: string) => string;
  due: (date: string) => string;
  pastDue: string;
  why: (why: MeetingSettleWhy) => string;
  throughUnit: (unit: string) => string;
  stance: (says: string, subject: string, speakers: string) => string;
  more: (count: number) => string;
  /** How many other claims rest on the words of a last-word line. */
  alsoBacks: (count: number) => string;
  nothing: string;
  sections: {
    betweenThem: string;
    ask: string;
    couldSettle: string;
    promised: string;
    owed: string;
    saidAbout: string;
    lastWord: string;
  };
}

const fileOf = (slug: string) => `${slug}.md`;
const titles = (refs: readonly MeetingRef[]) => refs.map((ref) => ref.title).join(', ');

function claimLine(claim: OverviewClaim, words: MeetingBriefWords, answer?: string): string {
  const speaker = claim.by ? `${words.titleOf(claim.by)}, ` : '';
  const head = answer ? `${answer}: ` : '';
  return `${head}“${claim.quote}” (${speaker}${claim.when}, ${claim.source})`;
}

function sideLines(sides: readonly MeetingSide[], says: string, words: MeetingBriefWords): string[] {
  return sides.flatMap((side) => side.claims.map((claim) => `  - ${claimLine(claim, words, words.answerLabel(says, side.answer))}`));
}

function promiseLine(promise: MeetingPromise, words: MeetingBriefWords): string {
  const parts = [promise.title];
  if (promise.due) parts.push(words.due(promise.due));
  if (promise.state) parts.push(words.answerLabel('state', promise.state));
  if (promise.pastDue) parts.push(words.pastDue);
  if (promise.throughUnit) parts.push(words.throughUnit(promise.throughUnit.title));
  return `- [ ] ${parts.join(' · ')} (${fileOf(promise.slug)})`;
}

function section(heading: string, lines: readonly string[]): string[] {
  return lines.length > 0 ? ['', heading, '', ...lines] : [];
}

/**
 * The brief as a Markdown checklist: the date and the seats, the places the room said different
 * things about, then each seat's sections. Every line names its file, and every line drawn from a
 * claim carries the claim's exact words, who said them, when and the source.
 */
export function meetingBriefMarkdown(brief: MeetingBrief, today: string, words: MeetingBriefWords): string {
  const out = [`# ${words.heading} · ${today}`, '', brief.people.map((person) => person.seat.title).join(' · ')];
  out.push(...section(`## ${words.sections.betweenThem}`, brief.betweenThem.flatMap((place) => [
    `- [ ] ${place.title} · ${words.relationLabel(place.says)} (${fileOf(place.slug)})`,
    ...sideLines(place.sides, place.says, words),
  ])));
  for (const person of brief.people) {
    out.push('', `## ${person.seat.title}`);
    const lines = [
      ...section(`### ${words.sections.ask}`, person.ask.map((ask) => `- [ ] ${ask.title}: ${ask.text.trim()} (${fileOf(ask.slug)})`)),
      ...section(`### ${words.sections.couldSettle}`, person.couldSettle.flatMap((settle) => [
        `- [ ] ${[settle.title, words.relationLabel(settle.says), words.why(settle.why), ...(settle.throughUnit ? [words.throughUnit(settle.throughUnit.title)] : [])].join(' · ')} (${fileOf(settle.slug)})`,
        ...sideLines(settle.sides, settle.says, words),
      ])),
      ...section(`### ${words.sections.promised}`, person.promised.map((promise) => promiseLine(promise, words))),
      ...section(`### ${words.sections.owed}`, person.owed.map((promise) => promiseLine(promise, words))),
      ...section(`### ${words.sections.saidAbout}`, person.saidAbout.map((said) => {
        const subject = said.throughUnit ? said.throughUnit.title : person.seat.title;
        return `- [ ] ${said.title} · ${words.stance(said.says, subject, titles(said.saidBy))} (${fileOf(said.slug)})`;
      })),
      ...section(`### ${words.sections.lastWord}`, [
        ...person.lastWord.map((word) => {
          const line = `- [ ] ${word.title} · ${words.relationLabel(word.says)} · ${claimLine(word.claim, words, words.answerLabel(word.says, word.answer))}`;
          return word.alsoBacks > 0 ? `${line} · ${words.alsoBacks(word.alsoBacks)}` : line;
        }),
        ...(person.lastWordMore > 0 ? [`- ${words.more(person.lastWordMore)}`] : []),
      ]),
    ];
    out.push(...(lines.length > 0 ? lines : ['', words.nothing]));
  }
  return `${out.join('\n')}\n`;
}
