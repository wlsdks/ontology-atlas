import { useCallback, useMemo } from 'react';
import { useDataSourceMode } from '@/entities/vault-session';
import { projectNoteOfManifest, useLocalVault } from '@/entities/vault-session';
import {
  buildStarterDisplaySync,
  projectStartKeys,
  projectKeyChanges,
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
    displayNames: input.nameEn?.trim() ? [{ locale: 'en', name: input.nameEn.trim() }] : [],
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

export interface ProjectMutations {
  /** Answers where the note is and the exact text it holds, for an Undo. */
  createProject: (input: ProjectInput) => Promise<{ slug: string; text: string }>;
  /** Answers the exact text it wrote, for an Undo; `false` when the note already said it. */
  updateProject: (input: ProjectInput) => Promise<string | false>;
  /** Answers the exact text it wrote, for an Undo; `false` when the note already said it. */
  patchProject: (
    slug: string,
    patch: ProjectFrontmatterPatch,
  ) => Promise<string | false>;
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

/** A rename takes the document's own `#` line along where it says the old name, as a rename on the map does. */
function headingWith(doc: VaultDoc | undefined, next: string | undefined): { heading?: { previous: string; next: string } } {
  const previous = doc?.frontmatter.name ?? doc?.frontmatter.title;
  return typeof previous === 'string' && next !== undefined && next !== previous ? { heading: { previous, next } } : {};
}

/** A form opened on the borrowed body opening and left alone: writing it would invent a description. */
function leavesBorrowedDescription(
  { doc, project }: { doc: VaultDoc; project: FolderProject },
  next: string | null | undefined,
): boolean {
  return writtenDescription(doc) === null && next?.trim() === project.description.trim();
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
      return vault.createNodeDoc(newProjectRequest(input));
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
        return (await vault.createNodeDoc(newProjectRequest(input))).text;
      }
      const fm: Record<string, string | number | boolean | string[] | null> = {
        kind: 'project',
        name: input.name,
        slug: input.slug,
        ...(found ? projectKeyChanges(found.project, input) : projectStartKeys(input)),
      };
      // A full-form rename also refreshes a still-default display_<locale>.
      if (existing) {
        Object.assign(fm, buildStarterDisplaySync(existing.frontmatter, input.name));
        const englishName = input.nameEn?.trim() ?? '';
        if (englishName !== (found!.project.displayNames?.en?.trim() ?? '')) fm.display_en = englishName || null;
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
      return vault.updateFrontmatter(slug, fm, { expectedMtime: seenTimeOf(vault.manifest, slug), ...headingWith(existing, input.name) });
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

      return vault.updateFrontmatter(existing.slug, updates, { expectedMtime: existing.mtime, ...headingWith(existing, patch.name) });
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
