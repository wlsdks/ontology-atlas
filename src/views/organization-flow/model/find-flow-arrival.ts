import type { OrganizationFlow, OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** What one find turn added to the process it asked about: new steps, and the questions it asked. */
export interface FindFlowArrival {
  process: string;
  title: string;
  steps: number;
  questions: number;
}

/** The open questions the folder's work documents hold. */
export function workQuestions(overview: OrganizationOverview): number {
  return overview.documents.reduce((count, doc) => count + (doc.type === 'work' ? doc.openQuestions.length : 0), 0);
}

const stepsOf = (flow: OrganizationFlow, process: string) => new Set(flow.processes.find((entry) => entry.slug === process)?.steps.map((step) => step.slug) ?? []);

/**
 * Compares the process's steps before the press with those after the turn: a step is new when the
 * process did not hold it before. A work without steps before is a process with none.
 */
export function findFlowArrival(process: { slug: string; title: string }, before: OrganizationFlow, after: OrganizationFlow, questionsBefore: number, questionsAfter: number): FindFlowArrival {
  const held = stepsOf(before, process.slug);
  const steps = [...stepsOf(after, process.slug)].filter((slug) => !held.has(slug)).length;
  return { process: process.slug, title: process.title, steps, questions: Math.max(0, questionsAfter - questionsBefore) };
}
