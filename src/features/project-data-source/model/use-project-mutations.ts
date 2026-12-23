import { useCallback, useMemo } from 'react';
import { useDataSourceMode } from '@/entities/vault-session';
import { projectNoteOfManifest, useLocalVault } from '@/entities/vault-session';
import {
  buildStarterDisplaySync,
  projectStartKeys,
  projectToFrontmatter,
  type FolderProject,
  type VaultDoc,
  type VaultManifest,
  writtenDescription,
} from '@/entities/docs-vault';
import type { ProjectInput } from '@/entities/project';
import type { DataSourceMode } from '@/shared/lib/vault-folder/data-source-mode';
import { editDescription, keyUpdatesOf, type NewNodeRequest } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';

/** The time of the version of a note the page shows, which an edit or a deletion of it states. */
function seenTimeOf(manifest: VaultManifest | null, slug: string): number | undefined {
  return manifest?.docs.find((doc) => doc.slug === slug)?.mtime;
}

/** A project the person creates, made in Rust at the address the form chose. */
function newProjectRequest(input: ProjectInput): NewNodeRequest {
  return {
    kind: 'project',
    title: input.name,
    slug: input.slug,
    createdBy: 'human',
    displayNames: [],
    keys: keyUpdatesOf(projectStartKeys(input)),
  };
}

export interface ProjectFrontmatterPatch {
  name?: string;
  displayName?: { locale: string; value: string };
  description?: string | null;
  owner?: string | null;
  tags?: string[] | null;
}

/** Puts the file back as it stood before the patch, byte for byte; refused once anything else wrote it. */
export type UndoProjectPatch = () => Promise<void>;

export interface ProjectMutations {
  createProject: (input: ProjectInput) => Promise<void>;
  updateProject: (input: ProjectInput) => Promise<void>;
  patchProject: (
    slug: string,
    patch: ProjectFrontmatterPatch,
  ) => Promise<UndoProjectPatch | null>;
  /** Replaces exactly the words shown as the description: the frontmatter's, else the first paragraph. */
  describeProject: (slug: string, next: string) => Promise<void>;
  deleteProject: (slug: string) => Promise<void>;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  mode: DataSourceMode;
}

const NO_FOLDER_REJECTION =
  'Cannot change projects before a folder is open. Open a markdown folder first.';

/** Refusal while no folder is open, caught by `ProjectEditorPage` for localized copy; buttons are disabled up front. */
export class ProjectNoFolderError extends Error {
  constructor() {
    super(NO_FOLDER_REJECTION);
    this.name = 'ProjectNoFolderError';
  }
}

/** A form opened on the borrowed body opening and left alone: writing it would invent a description. */
function leavesBorrowedDescription(
  { doc, project }: { doc: VaultDoc; project: FolderProject },
  next: string | null | undefined,
): boolean {
  return writtenDescription(doc) === null && next?.trim() === project.description.trim();
}

/** A file's text for an Undo, `null` when it cannot be read: the edit itself still stands. */
async function textOf(file: FileSystemFileHandle | undefined): Promise<string | null> {
  try {
    return file ? await (await file.getFile()).text() : null;
  } catch {
    return null;
  }
}

export function useProjectMutations(): ProjectMutations {
  const mode = useDataSourceMode();
  const vault = useLocalVault('example', 'fileHandles', 'manifest');

  const createProject = useCallback(
    async (input: ProjectInput) => {
      if (mode === 'no-folder') throw new ProjectNoFolderError();
      const found = projectNoteOfManifest(vault.manifest, input.slug);
      const existing = found?.doc;
      const slug = `projects/${input.slug}`;
      if (existing || vault.fileHandles.has(slug)) {
        throw new Error(`Project slug already exists: "${input.slug}"`);
      }
      await vault.createNodeDoc(newProjectRequest(input));
    },
    [mode, vault],
  );

  const updateProject = useCallback(
    async (input: ProjectInput) => {
      if (mode === 'no-folder') throw new ProjectNoFolderError();
      const found = projectNoteOfManifest(vault.manifest, input.slug);
      const existing = found?.doc;
      const slug = existing?.slug ?? `projects/${input.slug}`;
      if (!existing && !vault.fileHandles.has(slug)) {
        await vault.createNodeDoc(newProjectRequest(input));
        return;
      }
      const fm = projectToFrontmatter(input);
      // A full-form rename also refreshes a still-default display_<locale>.
      if (existing) {
        Object.assign(fm, buildStarterDisplaySync(existing.frontmatter, input.name));
        if (leavesBorrowedDescription(found!, input.description)) delete fm.description;
      }
      // Keep the existing title-only key shape so no duplicate title/name pair appears.
      if (
        existing &&
        typeof existing.frontmatter.title === 'string' &&
        typeof existing.frontmatter.name !== 'string'
      ) {
        delete fm.name;
        fm.title = input.name;
      }
      await vault.updateFrontmatter(slug, fm, { expectedMtime: seenTimeOf(vault.manifest, slug) });
    },
    [mode, vault],
  );

  const patchProject = useCallback(
    async (slug: string, patch: ProjectFrontmatterPatch) => {
      if (mode === 'no-folder') throw new ProjectNoFolderError();
      const found = projectNoteOfManifest(vault.manifest, slug);
      const existing = found?.doc;
      if (!existing) {
        throw new Error(`Project not found: "${slug}"`);
      }

      const updates: Record<
        string,
        string | number | boolean | string[] | null
      > = {};
      if (patch.name !== undefined) {
      // A title-only project stays title-only on inline rename.
        const nameKey =
          typeof existing.frontmatter.name === 'string'
            ? 'name'
            : typeof existing.frontmatter.title === 'string'
              ? 'title'
              : 'name';
        updates[nameKey] = patch.name;
        Object.assign(updates, buildStarterDisplaySync(existing.frontmatter, patch.name));
      }
      if (patch.displayName !== undefined) {
        updates[`display_${patch.displayName.locale}`] = patch.displayName.value;
      }
      if (patch.description !== undefined && !leavesBorrowedDescription(found!, patch.description)) {
        updates.description = patch.description;
      }
      if (patch.owner !== undefined) {
        updates.owner = patch.owner;
      }
      if (patch.tags !== undefined) {
        updates.tags = patch.tags;
      }

      const before = await textOf(vault.fileHandles.get(existing.slug));
      await vault.updateFrontmatter(existing.slug, updates, {
        expectedMtime: existing.mtime,
      });
      const after = await textOf(vault.fileHandles.get(existing.slug));
      if (before === null || after === null || before === after) return null;
      return () => vault.saveDoc(existing.slug, before, { expectedText: after });
    },
    [mode, vault],
  );

  const describeProject = useCallback(
    async (slug: string, next: string) => {
      if (mode === 'no-folder') throw new ProjectNoFolderError();
      const found = projectNoteOfManifest(vault.manifest, slug);
      const existing = found?.doc;
      const handle = existing ? vault.fileHandles.get(existing.slug) : undefined;
      if (!existing || !handle) throw new Error(`Project not found: "${slug}"`);
      const raw = await (await handle.getFile()).text();
      const content = await editDescription(raw, next);
      // The person saw the manifest's version; the text is what `content` was made from.
      if (content !== raw) await vault.saveDoc(existing.slug, content, { expectedMtime: existing.mtime, expectedText: raw });
    },
    [mode, vault],
  );

  const deleteProject = useCallback(
    async (slug: string) => {
      if (mode === 'no-folder') throw new ProjectNoFolderError();
      const found = projectNoteOfManifest(vault.manifest, slug);
      const existing = found?.doc;
      const path = existing?.slug ?? `projects/${slug}`;
      if (!vault.fileHandles.has(path)) return;
      await vault.deleteDoc(path, { expectedMtime: seenTimeOf(vault.manifest, path) });
    },
    [mode, vault],
  );

  // The read-only example has documents but takes no write.
  const capabilities = useMemo(
    () => ({
      canCreate: mode !== 'no-folder' && !vault.example,
      canEdit: mode !== 'no-folder' && !vault.example,
      canDelete: mode !== 'no-folder' && !vault.example,
    }),
    [mode, vault.example],
  );

  return {
    createProject,
    updateProject,
    patchProject,
    describeProject,
    deleteProject,
    ...capabilities,
    mode,
  };
}
