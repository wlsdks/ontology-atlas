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

/** The answer's own count of the process's steps, the process itself left out; none when it is not a process. */
const stepCount = (flow: OrganizationFlow, process: string) => flow.processes.find((entry) => entry.slug === process)?.count.steps ?? 0;

/**
 * Compares the process's step count before the press with the one after the turn, as the answer
 * counts them. A work without steps before is a process with none.
 */
export function findFlowArrival(process: { slug: string; title: string }, before: OrganizationFlow, after: OrganizationFlow, questionsBefore: number, questionsAfter: number): FindFlowArrival {
  const steps = Math.max(0, stepCount(after, process.slug) - stepCount(before, process.slug));
  return { process: process.slug, title: process.title, steps, questions: Math.max(0, questionsAfter - questionsBefore) };
}
