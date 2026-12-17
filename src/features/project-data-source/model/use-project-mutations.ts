import { useCallback, useMemo } from 'react';
import { useDataSourceMode } from '@/entities/vault-session';
import { useLocalVault } from '@/entities/vault-session';
import {
  borrowedDescription,
  buildStarterDisplaySync,
  descriptionEdit,
  findProjectVaultDoc,
  projectStartKeys,
  projectToFrontmatter,
  type VaultDoc,
  writtenDescription,
} from '@/entities/docs-vault';
import type { ProjectInput } from '@/entities/project';
import type { DataSourceMode } from '@/shared/lib/vault-folder/data-source-mode';
import { keyUpdatesOf, type NewNodeRequest } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';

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

export interface ProjectMutations {
  createProject: (input: ProjectInput) => Promise<void>;
  updateProject: (input: ProjectInput) => Promise<void>;
  patchProject: (
    slug: string,
    patch: ProjectFrontmatterPatch,
  ) => Promise<void>;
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
function leavesBorrowedDescription(doc: VaultDoc, next: string | null | undefined): boolean {
  return writtenDescription(doc) === null && next?.trim() === borrowedDescription(doc).trim();
}

export function useProjectMutations(): ProjectMutations {
  const mode = useDataSourceMode();
  const vault = useLocalVault('example', 'fileHandles', 'manifest');

  const createProject = useCallback(
    async (input: ProjectInput) => {
      if (mode === 'no-folder') throw new ProjectNoFolderError();
      const existing = vault.manifest
        ? findProjectVaultDoc(vault.manifest, input.slug)
        : null;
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
      const existing = vault.manifest
        ? findProjectVaultDoc(vault.manifest, input.slug)
        : null;
      const slug = existing?.slug ?? `projects/${input.slug}`;
      if (!existing && !vault.fileHandles.has(slug)) {
        await vault.createNodeDoc(newProjectRequest(input));
        return;
      }
      const fm = projectToFrontmatter(input);
      // A full-form rename also refreshes a still-default display_<locale>.
      if (existing) {
        Object.assign(fm, buildStarterDisplaySync(existing.frontmatter, input.name));
        if (leavesBorrowedDescription(existing, input.description)) delete fm.description;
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
      const expectedMtime =
        existing?.mtime ??
        vault.manifest?.docs.find((doc) => doc.slug === slug)?.mtime;
      await vault.updateFrontmatter(slug, fm, { expectedMtime });
    },
    [mode, vault],
  );

  const patchProject = useCallback(
    async (slug: string, patch: ProjectFrontmatterPatch) => {
      if (mode === 'no-folder') throw new ProjectNoFolderError();
      const existing = vault.manifest
        ? findProjectVaultDoc(vault.manifest, slug)
        : null;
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
      if (patch.description !== undefined && !leavesBorrowedDescription(existing, patch.description)) {
        updates.description = patch.description;
      }
      if (patch.owner !== undefined) {
        updates.owner = patch.owner;
      }
      if (patch.tags !== undefined) {
        updates.tags = patch.tags;
      }

      await vault.updateFrontmatter(existing.slug, updates, {
        expectedMtime: existing.mtime,
      });
    },
    [mode, vault],
  );

  const describeProject = useCallback(
    async (slug: string, next: string) => {
      if (mode === 'no-folder') throw new ProjectNoFolderError();
      const existing = vault.manifest ? findProjectVaultDoc(vault.manifest, slug) : null;
      const handle = existing ? vault.fileHandles.get(existing.slug) : undefined;
      if (!existing || !handle) throw new Error(`Project not found: "${slug}"`);
      const raw = await (await handle.getFile()).text();
      const change = descriptionEdit(raw, next);
      // The person saw the manifest's version; the text is what `content` was made from.
      if (change && 'content' in change) {
        await vault.saveDoc(existing.slug, change.content, { expectedMtime: existing.mtime, expectedText: raw });
      } else if (change) {
        await vault.updateFrontmatter(existing.slug, { description: change.description }, { expectedMtime: existing.mtime });
      }
    },
    [mode, vault],
  );

  const deleteProject = useCallback(
    async (slug: string) => {
      if (mode === 'no-folder') throw new ProjectNoFolderError();
      const existing = vault.manifest
        ? findProjectVaultDoc(vault.manifest, slug)
        : null;
      const path = existing?.slug ?? `projects/${slug}`;
      if (!vault.fileHandles.has(path)) return;
      await vault.deleteDoc(path);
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
