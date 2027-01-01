import { filesForClient, type AgentClientId } from '../../lib/agent-clients';
import type { StarterShape } from '@/shared/lib/vault-folder/folder-contents';
import { useCallback, useRef, useState } from 'react';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import { verifyHandlePermission } from '@/entities/local-fs-handle';
import { readStrictUtf8Text, withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';
import { createFile, removeFile, replaceFile, versionOf } from '@/shared/lib/vault-folder/checked-save';
import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';
import { getTauriInvoke, getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import {
  noteTextToSave,
  createNodeFile,
  editBody,
  editFrontmatter,
  renameNote,
  type EditOf,
  type EditReply,
  type FrontmatterUpdateValue,
  type HeadingRename,
  type NewFileReply,
  type NewNodeRequest,
  type RelationRequest,
} from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';
import {
  EMPTY_REFERRER_REPORT,
  editFailureOf,
  namingRefusedFile,
  referrerReportOf,
  type ReferrerRewriteReport,
} from './native-edit-reply';
import {
  VaultConflictError,
  assertExpectedMtime,
  assertExpectedText,
  knownTime,
} from './vault-identity-guards';
import { removeMcpJsonEntry, resolveBundledLaunch, writeAgentConfigFiles } from './vault-sidecars';
import { FULL_STARTER_SHAPE, writeVaultStarter } from './vault-starter';
import { ExampleReadOnlyError } from './example-vault';
import type { VaultSessionCore } from './vault-state';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';

/**
 * The version of a note the person saw, by the time the folder's index gives it. Every edit states
 * it; a note the index has no time for is refused, never written unchecked.
 */
interface SeenNote {
  expectedMtime: number | undefined;
}

/** The exact text an edit was made from. */
interface EditedText {
  expectedText: string;
}

/** How a key edit is written. */
interface FrontmatterWriteOptions extends SeenNote {
  skipRefresh?: boolean;
  relation?: RelationRequest;
  heading?: HeadingRename;
}

/** The version a key edit or a move is checked against, as the commands take it. */
function editOfSeen({ expectedMtime }: SeenNote): EditOf {
  return { seenAt: knownTime(expectedMtime) };
}

/** Whether a write the app makes is the person's edit of the document; it is unless said otherwise. */
export interface OwnChange {
  isEdit?: boolean;
}

/** A write that failed because its folder is gone says so: the system only names a missing file. */
function useWriteInFolder<Args extends unknown[], Reply>(
  write: (...args: Args) => Promise<Reply>,
  { handle, lookForFolder }: { handle: FileSystemDirectoryHandle | null; lookForFolder: (handle: FileSystemDirectoryHandle) => Promise<boolean> },
) {
  return useCallback(async (...args: Args): Promise<Reply> => {
    try {
      return await write(...args);
    } catch (error) {
      if (handle && (await lookForFolder(handle))) throw codedFailure('vault-path-missing');
      throw error;
    }
  }, [handle, lookForFolder, write]);
}

/** The folder's list composes every name; a caller may hold one as the disk spells it. */
const composed = (slug: string) => slug.normalize('NFC');

export function useVaultDocWrites(
  { setState, stateRef, sidecarReadings, heldIdentity, load }: VaultSessionCore,
  openFolderHandle: FileSystemDirectoryHandle | null,
  /** Whether nothing stands at the folder's path any more; asked once a write into it failed. */
  lookForFolder: (handle: FileSystemDirectoryHandle) => Promise<boolean>,
) {
  /** Secures readwrite permission before any write; on refusal the state moves to 'permission-needed' and it still throws, so the caller's inline error shows. */
  const requireWritePermission = useCallback(
    async (handle: FileSystemDirectoryHandle | FileSystemFileHandle) => {
      const result = await verifyHandlePermission(handle, 'readwrite', { ask: true });
      if (result !== 'granted') {
        setState((s) => ({ ...s, status: 'permission-needed' }));
        throw new Error('Write permission denied');
      }
    },
    [setState],
  );

  const getParentAndName = useCallback(
    async (
      root: FileSystemDirectoryHandle | null,
      slug: string,
      createIntermediate: boolean,
    ): Promise<{
      parent: FileSystemDirectoryHandle;
      fileName: string;
    } | null> => {
      if (!root) return null;
      await requireWritePermission(root);
      const parts = slug.split('/').filter(Boolean);
      if (parts.length === 0) throw new Error('Empty slug');
      const fileName = `${parts.at(-1)}.md`;
      let parent: FileSystemDirectoryHandle = root;
      for (let i = 0; i < parts.length - 1; i += 1) {
        parent = await parent.getDirectoryHandle(parts[i], {
          create: createIntermediate,
        });
      }
      return { parent, fileName };
    },
    [requireWritePermission],
  );

  /** The open folder a write is made in, and the revision held before it. */
  const openState = useCallback(() => {
    const live = stateRef.current;
    if (live.example) throw new ExampleReadOnlyError();
    if (live.handle !== openFolderHandle) throw new Error('The folder this action was made for is no longer open');
    if (!live.manifest || live.manifestHandle !== live.handle) throw new Error('The folder is still being read');
    return { ...live, before: heldIdentity() };
  }, [stateRef, openFolderHandle, heldIdentity]);
  /** Waits until the screen shows the folder after the write: a revision past `before`. */
  const reloadIfOpen = useCallback(
    async ({ handle, before, isWrittenHere }: { handle: FileSystemDirectoryHandle | null; before: OpenVaultIdentity | null; isWrittenHere?: boolean }) => {
      if (handle && stateRef.current.handle === handle) await load(handle, { before, isWrittenHere });
    },
    [stateRef, load],
  );

  // Slugs the app itself just wrote, so the polling diff toaster does not report its own writes; a one-shot ledger cleared
  // on consumption, so only outside changes (an agent, an IDE) become toasts.
  const selfWrittenSlugsRef = useRef<Set<string>>(new Set());
  // slug → last self-write time in ms, the only source of "last edited · me". An mtime cannot
  // say who changed a file, so only writes through this API mark "me". Not cleared on consumption.
  const [selfEditTimestamps, setSelfEditTimestamps] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
  /** `isEdit: false` for a removal, or a file put back as it was: the app's own, but no edit by the person. */
  const markSelfWrite = useCallback((written: string, { isEdit = true }: OwnChange = {}) => {
    const slug = composed(written);
    selfWrittenSlugsRef.current.add(slug);
    if (!isEdit) return;
    setSelfEditTimestamps((previous) => {
      const next = new Map(previous);
      next.set(slug, Date.now());
      return next;
    });
  }, []);
  const forgetSelfEdit = useCallback((written: string) => {
    const slug = composed(written);
    setSelfEditTimestamps((previous) => {
      if (!previous.has(slug)) return previous;
      const next = new Map(previous);
      next.delete(slug);
      return next;
    });
  }, []);
  const unmarkSelfWrite = useCallback((written: string, { isEdit = true }: OwnChange = {}) => {
    const slug = composed(written);
    selfWrittenSlugsRef.current.delete(slug);
    if (isEdit) forgetSelfEdit(slug);
  }, [forgetSelfEdit]);
  const consumeSelfWrittenSlugs = useCallback((observedSlugs: ReadonlySet<string>): ReadonlySet<string> => {
    const consumed = new Set<string>();
    for (const slug of observedSlugs) {
      if (!selfWrittenSlugsRef.current.delete(slug)) continue;
      consumed.add(slug);
    }
    return consumed;
  }, []);
  /*
   * A refused save records which outside change it reported (slug + disk mtime), so the diff
   * toaster drops only that same notice (`consumeReportedConflicts`); a newer edit still reports.
   */
  const reportedConflictsRef = useRef<Map<string, number>>(new Map());
  const reportingConflict = useCallback((check: () => void) => {
    try {
      check();
    } catch (error) {
      if (error instanceof VaultConflictError) {
        reportedConflictsRef.current.set(composed(error.slug), error.currentMtime);
      }
      throw error;
    }
  }, []);
  /** Reads a note an edit is about to replace or remove; one that is no longer what the edit was made from is the conflict. */
  const readSeen = useCallback(
    async (slug: string, fh: FileSystemFileHandle, seen: Partial<SeenNote & EditedText>) => {
      const file = await fh.getFile();
      if ('expectedMtime' in seen) reportingConflict(() => assertExpectedMtime(slug, seen.expectedMtime, file.lastModified));
      const { expectedText } = seen;
      if (expectedText !== undefined) {
        const current = { text: await readStrictUtf8Text(file, `${slug}.md`), mtime: file.lastModified };
        reportingConflict(() => assertExpectedText(slug, expectedText, current));
      }
      return versionOf(file);
    },
    [reportingConflict],
  );
  /**
   * Runs the write or the removal made from a read. The native writer looks at the file again at its
   * rename, so a write that landed after the edit's own check passed is the same conflict, reported
   * the same way.
   */
  const writingOver = useCallback(async (slug: string, write: () => Promise<void>) => {
    try {
      await write();
    } catch (error) {
      if (!(error instanceof ChangedOnDiskError)) throw error;
      reportedConflictsRef.current.set(composed(slug), error.currentMtime);
      throw new VaultConflictError(slug, error.expectedMtime, error.currentMtime);
    }
  }, []);
  const consumeReportedConflicts = useCallback(
    (observed: ReadonlyMap<string, number | null>): ReadonlySet<string> => {
      const reported = new Set<string>();
      for (const [slug, mtime] of observed) {
        const conflictMtime = reportedConflictsRef.current.get(slug);
        if (conflictMtime === undefined) continue;
        reportedConflictsRef.current.delete(slug);
        if (conflictMtime === mtime) reported.add(slug);
      }
      return reported;
    },
    [],
  );

  /** The open folder's native path; the editor's key edits, body saves and new notes are made in Rust. */
  const nativeRootOrRefuse = useCallback((handle: FileSystemDirectoryHandle | null): string => {
    const rootPath = handle ? getTauriVaultRootPath(handle) : undefined;
    if (!rootPath || !getTauriInvoke()) throw new Error('no-runtime: the editor saves only in the installed app');
    return rootPath;
  }, []);
  /** A whole text with the identity it is saved under, decided in Rust against the note it replaces and every other note. */
  const identified = useCallback(
    async (handle: FileSystemDirectoryHandle | null, slug: string, text: string, before: string | null, asOwnNote = false) => {
      try {
        return await noteTextToSave(nativeRootOrRefuse(handle), slug, text, before, asOwnNote);
      } catch (error) {
        throw editFailureOf(error, slug);
      }
    },
    [nativeRootOrRefuse],
  );
  /**
   * Runs a vault-edit command. Rust sends the revision that shows the save before it answers, and
   * names in it every note it wrote as the app's own, so nothing is marked here.
   */
  const runEdit = useCallback(
    async (slug: string, edit: () => Promise<EditReply>): Promise<EditReply> => {
      try {
        const reply = await edit();
        // As every read of the note answers it, which an Undo compares with.
        return typeof reply.text === 'string' ? { ...reply, text: withoutByteOrderMark(reply.text) } : reply;
      } catch (error) {
        const failure = editFailureOf(error, slug);
        if (failure instanceof VaultConflictError) {
          reportedConflictsRef.current.set(failure.slug, failure.currentMtime);
        }
        throw failure;
      }
    },
    [],
  );

  /**
   * Rewrites one slug's markdown file, requesting readwrite permission first, then rescans.
   * `seen.expectedText` is the text `content` was made from: a file that no longer holds exactly it
   * throws `VaultConflictError` and nothing is written. `seen.expectedMtime` adds the version the
   * person saw when that is an older one (the index's) than the text. Resolves to the text written, as
   * a read answers it: `content` in the line endings of the file it replaces, whose byte order mark
   * stays too, with a `uid:` line where a concept's text had none. `seen.isEdit: false` puts the text
   * back as it was before the person's last edit, which then is no edit of theirs any more.
   */
  const saveDoc = useCallback(
    async (
      slug: string,
      content: string,
      seen: EditedText & Partial<SeenNote> & OwnChange,
    ): Promise<string> => {
      const live = openState();
      const fh = live.fileHandles.get(slug);
      if (!fh) throw new Error(`Local vault: no file handle for "${slug}"`);
      const text = await namingRefusedFile(slug, async () => {
        await requireWritePermission(fh);
        const version = await readSeen(slug, fh, seen);
        const written = await identified(live.handle, slug, content, 'text' in version ? version.text : seen.expectedText);
        await writingOver(slug, () => replaceFile(fh, written, version));
        return withoutByteOrderMark(written);
      });
      markSelfWrite(slug, { isEdit: seen.isEdit });
      if (seen.isEdit === false) forgetSelfEdit(slug);
      await reloadIfOpen({ ...live, isWrittenHere: true });
      return text;
    },
    [openState, reloadIfOpen, requireWritePermission, markSelfWrite, forgetSelfEdit, readSeen, identified, writingOver],
  );

  /**
   * Makes a note and resolves to the text written, as `saveDoc` does. `isRestore` puts back a file that
   * was deleted: exactly `content`, with no `uid:` it did not have and the byte order mark it had.
   */
  const createDoc = useCallback(
    async (slug: string, content: string, options: { skipRefresh?: boolean; asOwnNote?: boolean; isRestore?: boolean } & OwnChange = {}): Promise<string> => {
      const live = openState();
      if (live.fileHandles.has(slug)) {
        throw new Error(`Document already exists: "${slug}"`);
      }
      const text = options.isRestore ? content : await identified(live.handle, slug, content, null, options.asOwnNote);
      const resolved = await getParentAndName(live.handle, slug, true);
      if (!resolved) throw new Error('Vault is not open');
      try {
        await createFile(resolved.parent, resolved.fileName, text);
      } catch (error) {
        if (!(error instanceof ChangedOnDiskError)) throw error;
        throw new Error(`Document already exists: "${slug}"`);
      }
      markSelfWrite(slug, { isEdit: options.isEdit });
      // `opts.skipRefresh` lets a caller that creates several documents in a row (bootstrap)
      // reload only on the last write — same contract as `updateFrontmatter`.
      if (!options.skipRefresh) await reloadIfOpen(live);
      return text;
    },
    [openState, getParentAndName, identified, reloadIfOpen, markSelfWrite],
  );

  /**
   * Deletes the file for a slug; empty directories stay. `seen` is the version the person confirmed,
   * or the text the app itself wrote: a file changed since is refused, not removed. `skipRefresh`
   * lets a caller that removes several in a row read the folder once, after the last.
   */
  const deleteDoc = useCallback(
    async (slug: string, seen: SeenNote | EditedText, { skipRefresh = false }: { skipRefresh?: boolean } = {}) => {
      const live = openState();
      const resolved = await getParentAndName(live.handle, slug, false);
      if (!resolved) throw new Error('Vault is not open');
      const { parent, fileName } = resolved;
      const version = await readSeen(slug, await parent.getFileHandle(fileName), seen);
      // Marked first: the folder may be read again before the removal answers.
      markSelfWrite(slug, { isEdit: false });
      try {
        await writingOver(slug, () => removeFile(parent, fileName, version));
      } catch (error) {
        unmarkSelfWrite(slug, { isEdit: false });
        throw error;
      }
      if (!skipRefresh) await reloadIfOpen(live);
    },
    [openState, getParentAndName, reloadIfOpen, readSeen, writingOver, markSelfWrite, unmarkSelfWrite],
  );

  /**
   * Sets and removes frontmatter keys, keeping the body and every line no update names; a `null`
   * value removes its key. `options.relation` writes a relation the meaning editor changed and
   * `options.heading` renames the title heading, in the same write. `skipRefresh` avoids scroll
   * jumps in a run of calls; `rewriteBacklinks` is `reclassifyDoc`'s.
   */
  const writeFrontmatterPatch = useCallback(
    async (
      slug: string,
      updates: Record<string, FrontmatterUpdateValue>,
      options: FrontmatterWriteOptions & { rewriteBacklinks?: boolean },
    ): Promise<{ report: ReferrerRewriteReport; text: string | false }> => {
      const live = openState();
      const fh = live.fileHandles.get(slug);
      if (!fh) throw new Error(`Local vault: no file handle for "${slug}"`);
      const reply = await namingRefusedFile(slug, async () => {
        await requireWritePermission(fh);
        const rootPath = nativeRootOrRefuse(live.handle);
        return runEdit(slug, () =>
          editFrontmatter(rootPath, slug, updates, {
            of: editOfSeen(options),
            moveReferrers: options.rewriteBacklinks ?? false,
            relation: options.relation,
            heading: options.heading,
          }),
        );
      });
      if (reply.written.length > 0 && !options.skipRefresh) await reloadIfOpen(live);
      return { report: referrerReportOf(reply), text: reply.text ?? false };
    },
    [openState, reloadIfOpen, requireWritePermission, nativeRootOrRefuse, runEdit],
  );

  /**
   * The exact text the save wrote, or `false` when it wrote nothing: a relation already there, or keys
   * already set. An Undo is checked against this text, never against a later read of the file, which
   * can hold what an agent wrote since.
   */
  const updateFrontmatter = useCallback(
    async (
      slug: string,
      updates: Record<string, FrontmatterUpdateValue>,
      options: FrontmatterWriteOptions,
    ): Promise<string | false> => {
      return (await writeFrontmatterPatch(slug, updates, options)).text;
    },
    [writeFrontmatterPatch],
  );

  /**
   * A kind change where the document stands (`renameDoc` does the moving case): referrers then
   * move their entry to the new kind's list, and the returned report says what each got.
   */
  const reclassifyDoc = useCallback(
    (
      slug: string,
      updates: Record<string, FrontmatterUpdateValue>,
      seen: SeenNote,
    ): Promise<ReferrerRewriteReport> =>
      writeFrontmatterPatch(slug, updates, { ...seen, rewriteBacklinks: true }).then(({ report }) => report),
    [writeFrontmatterPatch],
  );

  /**
   * Replaces the body below the frontmatter. `seen.expectedText` is the text the person edited:
   * a file that no longer holds exactly it is refused and nothing is written. Answers as
   * `updateFrontmatter` does.
   */
  const saveDocBody = useCallback(
    async (slug: string, body: string, seen: EditedText): Promise<string | false> => {
      const live = openState();
      const fh = live.fileHandles.get(slug);
      if (!fh) throw new Error(`Local vault: no file handle for "${slug}"`);
      const reply = await namingRefusedFile(slug, async () => {
        await requireWritePermission(fh);
        const rootPath = nativeRootOrRefuse(live.handle);
        return runEdit(slug, () => editBody(rootPath, slug, body, seen.expectedText));
      });
      if (reply.written.length > 0) await reloadIfOpen(live);
      return reply.text ?? false;
    },
    [openState, reloadIfOpen, requireWritePermission, nativeRootOrRefuse, runEdit],
  );

  /** Makes a new node's note; Rust mints its uid and answers where it is and what it holds. */
  const createNodeDoc = useCallback(
    async (node: NewNodeRequest): Promise<NewFileReply> => {
      const live = openState();
      const rootPath = nativeRootOrRefuse(live.handle);
      if (live.handle) await requireWritePermission(live.handle);
      let made: NewFileReply;
      try {
        made = await createNodeFile(rootPath, node);
      } catch (error) {
        throw editFailureOf(error, '');
      }
      await reloadIfOpen(live);
      return made;
    },
    [openState, reloadIfOpen, requireWritePermission, nativeRootOrRefuse],
  );

  /**
   * What a kind change would do to the notes that name this one, writing nothing: the same plan
   * the save runs, at `newSlug` when the change moves the note to its kind's folder.
   */
  const previewKindChange = useCallback(
    async (slug: string, newSlug: string, newKind: string): Promise<ReferrerRewriteReport> => {
      const live = openState();
      const rootPath = nativeRootOrRefuse(live.handle);
      const reply =
        newSlug === slug
          ? await editFrontmatter(rootPath, slug, { kind: newKind }, { of: 'preview', moveReferrers: true })
          : await renameNote(rootPath, slug, newSlug, { of: 'preview', updates: { kind: newKind }, moveReferrers: true });
      return referrerReportOf(reply);
    },
    [openState, nativeRootOrRefuse],
  );

  /**
   * Changes a slug path (rename or move): the note is written at the new address, with
   * `frontmatterUpdates` applied and its own `slug:` following, then the original goes; identical
   * slugs are a no-op. `rewriteBacklinks` rewrites references best effort, without undoing the
   * rename; a kind change also moves referrer entries, and the report names them.
   */
  const renameDoc = useCallback(
    async (
      oldSlug: string,
      newSlug: string,
      options: SeenNote & {
        rewriteBacklinks?: boolean;
        frontmatterUpdates?: Record<string, FrontmatterUpdateValue>;
      },
    ): Promise<ReferrerRewriteReport> => {
      const live = openState();
      if (oldSlug === newSlug) return EMPTY_REFERRER_REPORT;
      const oldFh = live.fileHandles.get(oldSlug);
      if (!oldFh) throw new Error(`Local vault: no file handle for "${oldSlug}"`);
      await requireWritePermission(oldFh);
      const rootPath = nativeRootOrRefuse(live.handle);
      const reply = await runEdit(oldSlug, () =>
        renameNote(rootPath, oldSlug, newSlug, {
          updates: options.frontmatterUpdates,
          of: editOfSeen(options),
          moveReferrers: options.rewriteBacklinks ?? false,
        }),
      );
      await reloadIfOpen(live);
      return referrerReportOf(reply);
    },
    [openState, reloadIfOpen, requireWritePermission, nativeRootOrRefuse, runEdit],
  );

  /**
   * Writes the ontology starter into the open folder and rescans. Config files are seeded only
   * when the bundled agent server is installable; existing files are skipped. `starterLocale` is
   * required so no creation path falls back to English bodies. For an already open folder;
   * creation doors pass the starter to `open`/`openRecent` instead.
   */
  const scaffoldOntology = useCallback(async (starterLocale: string, shape: StarterShape = FULL_STARTER_SHAPE) => {
    const live = openState();
    if (!live.handle) {
      throw new Error('Vault is not open');
    }
    const vaultHandle = live.handle;
    await requireWritePermission(vaultHandle);
    const { markdownCreated, agentConfigCreated, created, skipped, firstFailure } = await writeVaultStarter(
      vaultHandle,
      starterLocale,
      shape,
      (path) => {
        if (stateRef.current.handle === vaultHandle && path.endsWith('.md')) markSelfWrite(path.slice(0, -3));
      },
    );
    await reloadIfOpen(live);
    if (firstFailure) throw firstFailure;
    return { markdownCreated, agentConfigCreated, created, skipped };
  }, [openState, reloadIfOpen, requireWritePermission, stateRef, markSelfWrite]);

  /**
   * The write the "connect" button performs: only that client's file. Omitting `client` (the
   * starter scaffold) writes all of them.
   */
  const ensureAgentConfigs = useCallback(async (client?: AgentClientId) => {
    const live = openState();
    if (!live.handle) {
      throw new Error('Vault is not open');
    }
    const vaultHandle = live.handle;
    await requireWritePermission(vaultHandle);
    const launch = await resolveBundledLaunch();
    if (!launch) {
      throw new Error(
        'The bundled MCP server is not available here — open this vault in the installed app.',
      );
    }
    const result = await writeAgentConfigFiles(
      vaultHandle,
      launch,
      client ? filesForClient(client) : undefined,
    );
    await reloadIfOpen(live);
    return result;
  }, [openState, reloadIfOpen, requireWritePermission]);

  /** Shows the connection files as they are now. No note changed, so no revision will come to wait for. */
  const showAgentConfigs = useCallback(async (handle: FileSystemDirectoryHandle) => {
    const reading = await sidecarReadings.read(handle, ['agentConfigStatus']);
    if (stateRef.current.handle !== handle) return;
    const read = reading.take();
    setState((s) => (s.handle === handle ? { ...s, ...read, lastLoadedAt: Date.now() } : s));
  }, [setState, sidecarReadings, stateRef]);

  /**
   * The other half of "connect" for `.mcp.json`: takes out the entry shown as `seen` and hands back its
   * Undo, or `null` when another folder opened meanwhile, whose screen must not offer it. The Undo is
   * bound to this folder too: pressed once another is open, it is refused.
   */
  const disconnectMcpJson = useCallback(async (seen: string): Promise<(() => Promise<void>) | null> => {
    const { handle } = openState();
    if (!handle) throw new Error('Vault is not open');
    await requireWritePermission(handle);
    // A refusal shows the file again too, so the person sees what is there now.
    const undo = await removeMcpJsonEntry(handle, seen).finally(() => showAgentConfigs(handle));
    if (stateRef.current.handle !== handle) return null;
    return async () => {
      openState();
      await undo().finally(() => showAgentConfigs(handle));
    };
  }, [openState, requireWritePermission, showAgentConfigs, stateRef]);

  const folder = { handle: openFolderHandle, lookForFolder };
  return {
    saveDoc: useWriteInFolder(saveDoc, folder),
    saveDocBody: useWriteInFolder(saveDocBody, folder),
    createDoc: useWriteInFolder(createDoc, folder),
    createNodeDoc: useWriteInFolder(createNodeDoc, folder),
    deleteDoc: useWriteInFolder(deleteDoc, folder),
    renameDoc: useWriteInFolder(renameDoc, folder),
    scaffoldOntology: useWriteInFolder(scaffoldOntology, folder),
    ensureAgentConfigs: useWriteInFolder(ensureAgentConfigs, folder),
    disconnectMcpJson: useWriteInFolder(disconnectMcpJson, folder),
    updateFrontmatter: useWriteInFolder(updateFrontmatter, folder),
    reclassifyDoc: useWriteInFolder(reclassifyDoc, folder),
    selfEditTimestamps,
    markSelfWrite,
    unmarkSelfWrite,
    consumeSelfWrittenSlugs,
    consumeReportedConflicts,
    previewKindChange,
  };
}
