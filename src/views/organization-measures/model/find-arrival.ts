import type { MeasureReading, OrganizationMeasures, OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** What one find turn added: new measures, new values, the goals they are on, and the questions it asked. */
export interface FindArrival {
  measures: number;
  values: number;
  goals: number;
  questions: number;
}

/** The sentence a finished find turn ends on: what arrived, or that the sources name no number. */
export type FindArrivalSentence = 'measures' | 'values' | 'nothing';

/** The open questions the folder's goal documents hold. */
export function goalQuestions(overview: OrganizationOverview): number {
  return overview.documents.reduce((count, doc) => count + (doc.type === 'goal' ? doc.openQuestions.length : 0), 0);
}

/** A reading by what it says, so the same reading in two answers is counted once. */
const readingKey = (reading: MeasureReading) => [reading.when, reading.value, reading.source, reading.quote].join('\u0000');

/**
 * Compares the folder's measures before the press with those after the turn: a measure is new when
 * its goal had none of that name (the command shows each measure by the name first written), and a
 * value is new beyond the copies of it already there. Each answer is walked once: O(readings).
 */
export function findArrival(before: OrganizationMeasures, after: OrganizationMeasures, questionsBefore: number, questionsAfter: number): FindArrival {
  const held = new Map<string, number>();
  const names = new Set<string>();
  for (const goal of before.goals) {
    for (const measure of goal.measures) {
      names.add(`${goal.slug}\u0000${measure.name}`);
      for (const reading of measure.readings) {
        const key = `${goal.slug}\u0000${measure.name}\u0000${readingKey(reading)}`;
        held.set(key, (held.get(key) ?? 0) + 1);
      }
    }
  }
  let measures = 0;
  let values = 0;
  const goals = new Set<string>();
  for (const goal of after.goals) {
    for (const measure of goal.measures) {
      if (!names.has(`${goal.slug}\u0000${measure.name}`)) {
        measures += 1;
        goals.add(goal.slug);
      }
      for (const reading of measure.readings) {
        const key = `${goal.slug}\u0000${measure.name}\u0000${readingKey(reading)}`;
        const copies = held.get(key) ?? 0;
        if (copies > 0) {
          held.set(key, copies - 1);
          continue;
        }
        values += 1;
        goals.add(goal.slug);
      }
    }
  }
  return { measures, values, goals: goals.size, questions: Math.max(0, questionsAfter - questionsBefore) };
}

export function findArrivalSentence(arrival: FindArrival): FindArrivalSentence {
  if (arrival.measures > 0) return 'measures';
  return arrival.values > 0 ? 'values' : 'nothing';
}

/** Where "Find measures in the sources" stands: the stage's action with goals and no measure, the header's beside a list. */
export function findMeasuresPlace(state: string): 'stage' | 'header' | null {
  if (state === 'no-measure') return 'stage';
  return state === 'rows' ? 'header' : null;
}
