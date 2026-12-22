import type { QuestionRow, RowDocument } from '../../src/shared/lib/vault-folder/native-vault/tauri-for-you';

/**
 * Documents as `for_you_rows` hands them to the page. The long one is this repository's own
 * `docs/ontology/capabilities/organization-folder.md`, word for word, so the sheet is judged on
 * text a person wrote rather than on filler.
 */
const ORGANIZATION_DOCUMENT: RowDocument = {
  slug: 'capabilities/organization-folder',
  definition: 'Keeps how a customer\'s organization runs in a folder kind of its own: documents under `organization/` whose claims each carry who wrote, said or saw it, when, the source file and its exact words. One screen shows where those accounts differ, and a person rules which one holds. Before a meeting, the person ticks the seats that will be in the room and reads one brief of the claims that matter to each. The org chart draws the same claims as rooms and seats: who sits where, who holds which decision, system and work, and where those accounts differ. The report arranges them as the findings the person hands to the customer, and names no speaker and quotes nothing that was said.',
  excludes: [
    'Code: these documents never carry `kind:` and never reach the map, the concept validator or the concept tools.',
    'A document about a person, or an opinion of one.',
  ],
  includes: [
    'Refusing an agent write that changes a ruling or the person\'s reading; setting aside, when the folder is read, a document off the shape or a claim whose quote is not in its source, then asking the agent once to correct them.',
    'A read-the-sources turn over at most eight files, and a ruling with its undo.',
    'The brief before a meeting: where the seats of the room said different things, what to ask each, what each could settle, promises made and owed, what was said about them secondhand, and their last words, each line with its quote and file (`src-tauri/crates/organization-documents/src/meeting_brief.rs`).',
    'The org chart: units as nested rooms, seats in the room they are in, holdings as marks that are named only where accounts differ, goals that carry tension along the top and what nobody holds in a tray; a press dims the rest and draws the few lines that matter (`src-tauri/crates/organization-documents/src/organization_chart.rs`).',
    'Facts: a claim may say `fact`, a named value about its document\'s own subject (a count, a deadline, a schedule, a limit, what a system cannot hold); two standing values of one fact on one document are accounts that differ, and a fact\'s name passes the report\'s own-words rule before it is shown (`src-tauri/crates/organization-documents/src/document_judgement.rs`).',
    'The report for the customer: where paper and practice differ, where there is more than one answer, what nobody holds, goals that pull against each other, what is not known and promises past due; a spoken or seen claim is a count and a date, a stance that was only spoken is a count, and a written claim\'s file name is withheld when a spoken claim cites the same file (`src-tauri/crates/organization-documents/src/organization_report.rs`).',
  ],
  unverified: [
    { line: 31, statement: 'Run once to the end in the installed app with a real agent, on seven planted Korean sources: no shell command and no approval card, 55 documents, nothing set aside, a ruling written and shown, the brief and the report drawn from the result. The sixth sealed run, outside the app, wrote 197 claims of which 47 are facts. No run has read real material, and whether an engineer keeps the facts an agent writes is not known.' },
  ],
  path: 'src/views/organization/ui/OrganizationPage.tsx',
  readingChars: 2995,
};

/** Short enough to open as a card. */
const ARCHIVE_DOCUMENT: RowDocument = {
  slug: 'capabilities/export-archive',
  definition: 'Writes the whole folder as one archive a person can keep or hand over, with the map it drew beside the documents.',
  excludes: ['Reading an archive back in.'],
  includes: ['The documents as they stand on disk, and the pictures they cite (`src/features/export/write-archive.ts`).'],
  unverified: [],
  path: 'src/features/export/write-archive.ts',
  readingChars: 235,
};

type Locale = 'ko' | 'en';

export interface AskedQuestion {
  question: QuestionRow;
  document: RowDocument;
}

/** A question whose document takes the whole sheet. */
export const longQuestion = (locale: Locale): AskedQuestion => ({
  question: {
    slug: ORGANIZATION_DOCUMENT.slug,
    line: 32,
    statement: 'Do shell commands and agents outside ACP need a judge of their own?',
    name: locale === 'ko' ? '조직' : 'Organization',
    domain: locale === 'ko' ? '사람의 작업대' : "People's workbench",
  },
  document: ORGANIZATION_DOCUMENT,
});

/** A question whose document fits a card. */
export const shortQuestion = (locale: Locale): AskedQuestion => ({
  question: {
    slug: ARCHIVE_DOCUMENT.slug,
    line: 28,
    statement: 'Should an archive be readable without Atlas?',
    name: locale === 'ko' ? '폴더 내보내기' : 'Folder export',
    domain: locale === 'ko' ? '사람의 작업대' : "People's workbench",
  },
  document: ARCHIVE_DOCUMENT,
});
