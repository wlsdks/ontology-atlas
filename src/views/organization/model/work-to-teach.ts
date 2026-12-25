import { compareText } from '@/shared/lib/locale-text/text-order';
import type { WorkToTeach } from '@/shared/lib/organization/work-to-teach';
import { composedPath } from '@/shared/lib/preferences/taught-job-preference';
import type { OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { KNOWN_SHOWN, type Band, type DifferRow, type KnownRow } from './work-bands';

/** The most subjects named among what was left out. */
const LEFT_OUT_NAMED = 3;

export type BandJob = OrganizationOverview['workBands'][number]['jobs'][number];

/** A band's words, in the reader's language. */
export interface WorkWords {
  title: string;
  known: (row: KnownRow) => { label: string; value: string };
  subject: (row: DifferRow) => string;
  answers: (row: DifferRow) => string;
  list: (names: readonly string[]) => string;
  subjectWithAnswers: (subject: string, answers: string) => string;
  andMore: (subjects: string, count: number) => string;
}

/** What the sources settled about a work, in the band's order; nothing of a promise past its day. */
function settledRows({ differs, pastDue, paper, known }: Band): KnownRow[] {
  const late = new Set(pastDue.map(({ slug }) => slug));
  return [...differs.filter((row) => row.kind === 'known'), ...paper, ...known].filter(({ slug }) => !late.has(slug));
}

function leftOut(band: Band, words: WorkWords): string | null {
  const differs = band.differs.filter((row) => row.kind === 'differ');
  const [only] = differs;
  if (!only) return null;
  if (differs.length === 1) return words.subjectWithAnswers(words.subject(only), words.answers(only));
  const named = words.list(differs.slice(0, LEFT_OUT_NAMED).map(words.subject));
  return differs.length > LEFT_OUT_NAMED ? words.andMore(named, differs.length - LEFT_OUT_NAMED) : named;
}

/** What the first screen of Teach the AI starts with for the work of `band`. */
export function workToTeach(band: Band, words: WorkWords): WorkToTeach {
  const lines = settledRows(band)
    .map(words.known)
    .filter(({ value }) => value !== '')
    .slice(0, KNOWN_SHOWN)
    .map(({ label, value }) => `${label}: ${value}`);
  return { path: band.slug, title: words.title, text: [words.title, ...lines].join('\n'), leftOut: leftOut(band, words) };
}

/** The job a taught work opens: the one used last on this computer, else the first in tab order. */
export function jobToOpen(jobs: readonly BandJob[], used: readonly string[]): BandJob | undefined {
  const byPath = new Map(jobs.map((job) => [composedPath(job.path), job]));
  const last = used.find((path) => byPath.has(path));
  return last === undefined ? [...jobs].sort((a, b) => compareText(a.title, b.title))[0] : byPath.get(last);
}
