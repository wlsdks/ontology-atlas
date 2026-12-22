import type {
  ProjectSourceBindings,
  ProjectSourceMeasurement,
  ProjectSourceReading,
  ProposedProjectSource,
} from '@/shared/lib/project-source/project-source-protocol';
import type {
  ProjectSourceInspection,
  ProjectSourceQuestion,
} from '@/shared/lib/vault-folder/native-vault/tauri-project-source';

import { answerProjectSource } from '../../scripts/design/look/project-source-program.mjs';

/**
 * The connected-code commands over an in-memory folder, answered by the Rust the app runs. `inspect`
 * stands in for the walk of a code folder, and is asked with the folder the command would walk;
 * `gone` and `unreadable` may be changed between two commands, as a disk may.
 */
export function projectSourceProgram(input: {
  files: Map<string, string>;
  inspect: (rootPath: string) => Promise<ProjectSourceInspection | null>;
  gone?: string[];
  unreadable?: string[];
}) {
  const { files, inspect, gone = [], unreadable = [] } = input;
  const folder = {
    gone,
    unreadable,
    readText: async (path: string) => files.get(path) ?? null,
    writeText: async (path: string, text: string) => files.set(path, text),
    inspect,
    measuredAt: '2026-08-02T12:00:00.000Z',
  };
  return {
    files,
    list: () => answerProjectSource('read_project_source_bindings', { vaultPath: '' }, folder) as Promise<ProjectSourceBindings>,
    read: (question: ProjectSourceQuestion) =>
      answerProjectSource('read_project_source', question, folder) as Promise<ProjectSourceReading>,
    propose: (question: ProjectSourceQuestion) =>
      answerProjectSource('propose_project_source', question, folder) as Promise<ProposedProjectSource | null>,
    measure: (question: ProjectSourceQuestion & { rootPath: string | null }) =>
      answerProjectSource('measure_project_source', question, folder) as Promise<ProjectSourceMeasurement>,
  };
}

/** A note's file: its fields as JSON values, which are YAML. */
export function noteText(frontmatter: Record<string, unknown>, body = ''): string {
  return `---\n${Object.entries(frontmatter).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n')}\n---\n\n${body}`;
}
