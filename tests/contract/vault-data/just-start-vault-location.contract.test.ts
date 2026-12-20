import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DEFAULT_VAULT_PARENT_LABEL } from '@/features/docs-vault-local/lib/default-vault-naming';
import { HOME_PARENT_LABEL } from '@/widgets/new-folder/model/folder-name';

/**
 * Rust creates the folder and TypeScript writes the label, so only this test keeps them describing
 * the same location. The folder must stay outside the directories macOS protects with TCC.
 */
const REPO_ROOT = join(import.meta.dirname, '..', '..', '..');
const TCC_PROTECTED = ['Documents', 'Desktop', 'Downloads', 'Movies', 'Music', 'Pictures'];

function rustParentDirBody(): string {
  const source = readFileSync(join(REPO_ROOT, 'src-tauri', 'src', 'vault', 'location.rs'), 'utf8');
  const match = source.match(/fn default_vault_parent_dir\(home: &Path\) -> PathBuf \{([\s\S]*?)\n\}/);
  if (!match) throw new Error('default_vault_parent_dir not found in src-tauri/src/vault/location.rs');
  return match[1];
}

describe('vault location of just-start: both sides must name the same place', () => {
  it('the folder Rust creates and the name the screen reads out are the same', () => {
    const body = rustParentDirBody();
    // The label is `~/<container>`; the Rust side joins the same container onto $HOME.
    const container = DEFAULT_VAULT_PARENT_LABEL.replace(/^~[/\\]/, '');
    expect(container, 'the label does not point at a single folder under home').not.toContain('/');
    expect(
      body.includes(`join("${container}")`),
      `the screen says "${DEFAULT_VAULT_PARENT_LABEL}" but Rust creates somewhere else: ${body.trim()}`,
    ).toBe(true);
  });

  /*
   * The New step's home-folder card is a third place naming the location: it must render the same
   * label, never its own copy, and never a protected folder.
   */
  it('the door names the same place too: the home card renders the shared label', () => {
    expect(HOME_PARENT_LABEL).toBe(DEFAULT_VAULT_PARENT_LABEL);
    const folderName = readFileSync(join(REPO_ROOT, 'src', 'widgets', 'new-folder', 'model', 'folder-name.ts'), 'utf8');
    expect(folderName, 'the home card keeps its own copy of the location').toMatch(/HOME_PARENT_LABEL = DEFAULT_VAULT_PARENT_LABEL;/);
    const step = readFileSync(join(REPO_ROOT, 'src', 'widgets', 'new-folder', 'ui', 'NewFolderPlaceStep.tsx'), 'utf8');
    expect(step, 'the home card no longer shows where the folder goes').toContain('${HOME_PARENT_LABEL}/');
    for (const protectedDir of TCC_PROTECTED) {
      expect(HOME_PARENT_LABEL.split(/[/\\]/)).not.toContain(protectedDir);
    }
  });

  it('does not create inside a folder macOS protects', () => {
    const body = rustParentDirBody();
    for (const protectedDir of TCC_PROTECTED) {
      expect(
        body.includes(`join("${protectedDir}")`),
        `if "start without deciding" touches ${protectedDir}, the first screen becomes a permission dialog`,
      ).toBe(false);
      expect(DEFAULT_VAULT_PARENT_LABEL.split(/[/\\]/)).not.toContain(protectedDir);
    }
  });
});
