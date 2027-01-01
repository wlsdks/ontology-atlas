import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { bodyStartOffset, stripFrontmatterBlock } from '@/shared/lib/document-prose';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import type { FailureCopy } from '@/shared/lib/failures/use-failure-sentence';
import {
  clearEditorDraft,
  draftAfterSave,
  holdEditorText,
  inLineFeeds,
  oldDraftsCarried,
  readEditorDraft,
  resolveLoadedContent,
  settleSavedDraft,
  writeEditorDraft,
  type EditorDraft,
  type VaultDoc,
} from '@/entities/docs-vault';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { useDelayedVisible, useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { caretPoint, clampMenuToBox, scrollToOffset } from '../lib/caret-position';
import { keepEditorPlace, keptEditorPlace, registerOpenEditor, type EditorPlace } from '../lib/editor/editor-place';
import {
  fieldsEndOffset,
  firstEmptySectionOffset,
  insertLinkEdit,
  lineRange,
  prefixLineEdit,
  wrapSelectionEdit,
  type EditorOpening,
} from '../lib/editor/editor-text-edit';
import { firstDifference, fromFirstDifference } from '../lib/editor/first-difference';
import { cycleIndex, matchMentionCandidates } from '../lib/editor/mention-candidates';
import { saveFailureMessageKey } from '../lib/editor/save-failure';
import { saveStateOf } from '../lib/editor/save-status';
import {
  detectMentionTrigger,
  insertMentionRelation,
  MENTION_RELATIONS,
  type MentionRelationId,
} from '../lib/mention-relation';
import { Button, Chip, Dialog } from '@/shared/ui';
import { DocumentBand, type DocumentBandMark } from './DocumentBand';
import { DOCUMENT_COLUMN } from './DocumentHead';
import { EditorBar } from './editor/EditorBar';
import { EditorConflictBar } from './editor/EditorConflictBar';
import { EditorGoneBar } from './editor/EditorGoneBar';
import { EditorPreview } from './editor/EditorPreview';
import { MENTION_MENU_MAX_HEIGHT, MENTION_MENU_WIDTH } from './editor/mention-menu-box';
import { MentionRelationMenu } from './editor/MentionRelationMenu';
import { MentionTargetMenu } from './editor/MentionTargetMenu';
import { holdFor, afterRest } from '@/shared/lib/scheduling/delays';


/** What names another document on the screens that open one: Documents' own key, and the Wiki's. */
/** Stands for a text a stored draft does not name: no file but an empty one equals it, so a save asks first. */
const UNKNOWN_TEXT = '';
const REPLACED_BY = ['slug', 'page', 'source', 'view'];

interface Props {
  doc: VaultDoc;
  getDocContent: (slug: string) => Promise<string>;
  /**
   * Called on save. `expectedText` is the text the edit was made from: the source as this editor
   * read it, or as its last save wrote it. Resolves to the text now in the file, in the file's own
   * line endings, which may hold a line `content` lacks (a concept's `uid:`). Throws on failure.
   */
  onSave: (
    slug: string,
    content: string,
    expectedText: string,
  ) => Promise<string>;
  onClose: () => void;
  /**
   * Given while the document's file is gone from the folder: the words held stay, and Save makes a new
   * document of them at the address the old one had. Answers the text now in it, as `onSave` does.
   */
  onSaveAsNew?: ((slug: string, content: string) => Promise<string>) | null;
  allDocs?: VaultDoc[];
  /** The folder this draft belongs to: `useDocumentDraftScope()`. */
  vaultScope: string;
  /** The document's name, over the text, on a screen that names it nowhere else while it is written. */
  title?: string;
  /** One line that stays above the text while it is written: the question it answers, or its fault. */
  note?: { mark?: DocumentBandMark; text: string } | null;
  /** The 1-based line of the file to open on, selected; `fields` for what its properties lack. Without it the text opens at its own start. */
  openAtLine?: EditorOpening | null;
}

function placeIn(textarea: HTMLTextAreaElement | null): EditorPlace | null {
  return textarea && { selectionStart: textarea.selectionStart, selectionEnd: textarea.selectionEnd, scrollTop: textarea.scrollTop };
}

export function DocsVaultEditor({
  doc,
  getDocContent,
  onSave,
  onClose,
  onSaveAsNew = null,
  allDocs,
  vaultScope,
  title,
  note = null,
  openAtLine = null,
}: Props) {
  const t = useTranslations('vaultWidgets.editor');
  const isGone = onSaveAsNew !== null;
  const failureSentence = useFailureSentence();
  const locale = useLocale();
  const [content, setContent] = useState<string | null>(null);
  const [savedContent, setSavedContent] = useState<string | null>(null);
  const [loadedSlug, setLoadedSlug] = useState<string | null>(null);
  /*
   * A failure has two halves: `sentence` is rendered; `detail` is the machine half and only
   * reaches `data-failure-detail`.
   */
  const [error, setError] = useState<FailureCopy | null>(null);
  // The file changed under the edit: the person picks between its new text and theirs.
  const [conflict, setConflict] = useState(false);
  /** Texts of their own, not in the file and not on screen; the first is the next to come back. */
  const [aside, setAside] = useState<readonly string[]>([]);
  const [saving, setSaving] = useState(false);
  /** Saved as a new document that the folder does not list yet, so the screen still counts it as gone. */
  const [isAwaitingList, setAwaitingList] = useState(false);
  if (isAwaitingList && !isGone) setAwaitingList(false);
  /** What Discard would drop: the text on screen with the editor, or the one that Show would bring back. */
  const [discardOpen, setDiscardOpen] = useState<'close' | 'aside' | null>(null);
  const discardAsked = useHeldValue(discardOpen);
  /** The one asked about, from where it parts from the text on screen: two drafts of a document begin alike. */
  const askedText = useHeldValue(discardOpen === 'aside' && aside[0] !== undefined ? fromFirstDifference(aside[0], content ?? '') : null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [legacyDraftConflict, setLegacyDraftConflict] = useState(false);
  const [preview, setPreview] = useState(false);
  const [debounced, setDebounced] = useState<string | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const intent = useFocusIntent();
  // The caret goes where an edit leaves it once the edited text is in the textarea.
  const placeCaret = useCallback((start: number, end: number) => intent.step(() => {
    const ta = taRef.current;
    if (!ta) return false;
    ta.focus();
    ta.setSelectionRange(start, end);
    return true;
  }), [intent]);
  // The version unsaved edits were made from stays the one first read, or the conflict guard
  // compares two current values and silently overwrites an external change. The save is checked
  // by its text, since a time cannot see an edit inside the clock's grain; a draft records its time.
  const loadedMtimeRef = useRef<number | undefined>(doc.mtime);
  // The file's exact text, line endings and all; what is on screen is its words in line feeds.
  const baseTextRef = useRef<string | undefined>(undefined);
  /** The file's text as last read. */
  const fileTextRef = useRef<string | undefined>(undefined);
  /** The file's text each text put aside was made from. */
  const asideMadeFromRef = useRef(new Map<string, string>());
  const heldDraftRef = useRef<EditorDraft | null>(null);
  const pendingDraftRef = useRef<{ vaultScope: string; draft: EditorDraft } | null>(null);

  const [autocomplete, setAutocomplete] = useState<{
    query: string;
    start: number;
    active: number;
  } | null>(null);

  /*
   * The trigger is `@`, which writes a relation to frontmatter (`lib/mention-relation`); `[[` is
   * not kept alongside so there is one syntax for a real connection.
   */

  const acMatches = useMemo<VaultDoc[]>(() => {
    if (!autocomplete || !allDocs) return [];
    return matchMentionCandidates(allDocs, autocomplete.query, doc.slug, locale);
  }, [autocomplete, allDocs, doc.slug, locale]);
  /** Where the `@` starts whose list was closed or answered: it stays closed until the caret leaves the word. */
  const closedMentionRef = useRef<number | null>(null);

  /** `useHeldValue` takes a key because the model is a fresh object each render; without it React #301 loops. */
  /**
   * Opens once a query is typed, even with zero results, so a miss is visible; with only `@` it
   * shows the first 8.
   */
  const acHasQuery = (autocomplete?.query ?? '') !== '';
  const acEmpty = autocomplete !== null && acHasQuery && acMatches.length === 0;
  const acOpen = autocomplete !== null && (acMatches.length > 0 || acEmpty);
  const heldAutocomplete = useHeldValue(
    acOpen && autocomplete
      ? { query: autocomplete.query, active: autocomplete.active, matches: acMatches }
      : null,
    acOpen && autocomplete
      ? JSON.stringify([autocomplete.query, autocomplete.active])
      : null,
  );

  const dirty = content !== null && content !== savedContent;
  // Words that are not in the file: the ones on screen, or a text put aside while another shows.
  const holdsWords = dirty || aside.length > 0;
  // In refs so the load effect can judge a poll-driven re-fetch without listing them as dependencies
  // (which would re-fetch on every save).
  const holdsWordsRef = useRef(false);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  useEffect(() => {
    holdsWordsRef.current = holdsWords;
    dirtyRef.current = dirty;
    savingRef.current = saving;
  }, [dirty, holdsWords, saving]);

  // Preview debounce of 200ms to cushion react-markdown re-renders; a no-op while the preview is
  // off.
  useEffect(() => {
    if (!preview || content === null) return;
    const handle = afterRest(() => setDebounced(content), 200);
    return () => handle();
  }, [preview, content]);

  const previewBody = useMemo(
    () => stripFrontmatterBlock(debounced ?? content ?? ''),
    [debounced, content],
  );

  const wrapSelection = useCallback((wrapper: string, placeholder?: string) => {
    const ta = taRef.current;
    if (!ta || content === null) return;
    const ph = placeholder ?? t('placeholder');
    const edit = wrapSelectionEdit(content, ta.selectionStart, ta.selectionEnd, wrapper, ph);
    setContent(edit.content);
    placeCaret(edit.selectionStart, edit.selectionEnd);
  }, [content, t, placeCaret]);
  const prefixLine = useCallback((prefix: string) => {
    const ta = taRef.current;
    if (!ta || content === null) return;
    const edit = prefixLineEdit(content, ta.selectionStart, prefix);
    setContent(edit.content);
    placeCaret(edit.selectionStart, edit.selectionEnd);
  }, [content, placeCaret]);
  /**
   * The chosen concept before its relation is decided; stopping at the name would add nothing to
   * the graph.
   */
  const [pendingMention, setPendingMention] = useState<{
    doc: VaultDoc;
    trigger: { query: string; start: number };
  } | null>(null);
  const [pendingRelation, setPendingRelation] = useState<MentionRelationId>(
    MENTION_RELATIONS[0].id,
  );

  const [mentionNotice, setMentionNotice] = useState<'added' | 'exists' | 'failed' | null>(null);
  // The text the editor holds now, so a reply for an older text is never applied over a newer one.
  const contentNowRef = useRef(content);
  useEffect(() => {
    contentNowRef.current = content;
  }, [content]);
  useEffect(() => {
    if (!mentionNotice) return;
    const timer = holdFor(() => setMentionNotice(null), 2600);
    return () => timer();
  }, [mentionNotice]);

  const [menuAt, setMenuAt] = useState<{ top: number; left: number } | null>(null);
  const placeMenuAtCaret = useCallback((caretIndex: number) => {
    const ta = taRef.current;
    const host = ta?.parentElement;
    if (!ta || !host) return;
    const caret = caretPoint(ta, caretIndex);
    setMenuAt(
      clampMenuToBox({
        caret,
        box: { width: ta.clientWidth, height: ta.clientHeight },
        // Placement uses an upper bound on the menu size; a smaller real size leaves slack, never
        // clipping.
        menu: { width: MENTION_MENU_WIDTH, height: MENTION_MENU_MAX_HEIGHT },
      }),
    );
  }, []);

  const pickMentionTarget = useCallback(
    (doc: VaultDoc) => {
      if (!autocomplete) return;
      setPendingMention({
        doc,
        trigger: { query: autocomplete.query, start: autocomplete.start },
      });
      setPendingRelation(MENTION_RELATIONS[0].id);
      closedMentionRef.current = autocomplete.start;
      setAutocomplete(null);
    },
    [autocomplete],
  );

  const applyMentionRelation = useCallback(
    (relationId: MentionRelationId) => {
      const ta = taRef.current;
      if (!ta || content === null || !pendingMention) return;
      /*
       * Do not destructure this as `doc`: it shadows the edited document and the link comes out
       * as `./same-folder.md`.
       */
      const { doc: targetDoc, trigger } = pendingMention;
      const askedOn = content;
      setPendingMention(null);
      void insertMentionRelation({
        content: askedOn,
        editingSlug: doc.slug,
        trigger,
        target: {
          slug: targetDoc.slug,
          title: resolveLocaleDisplayName(targetDoc.frontmatter, locale, targetDoc.title),
        },
        relationId,
      }).then(
        (result) => {
          if (contentNowRef.current !== askedOn) return;
          setContent(result.content);
          setMentionNotice(result.relationAdded ? 'added' : 'exists');
          placeCaret(result.caret, result.caret);
        },
        () => setMentionNotice('failed'),
      );
    },
    [content, doc.slug, locale, pendingMention, placeCaret],
  );

  const closeMentionList = () => {
    closedMentionRef.current = autocomplete?.start ?? null;
    setAutocomplete(null);
  };
  const followMention = (source: string, caret: number) => {
    const match = detectMentionTrigger(source, caret);
    if (match?.start === closedMentionRef.current) return;
    closedMentionRef.current = null;
    if (match) placeMenuAtCaret(caret);
    setAutocomplete((cur) => {
      if (!match) return null;
      if (cur && cur.start === match.start && cur.query === match.query) return cur;
      return { ...match, active: 0 };
    });
  };

  const insertLink = useCallback(() => {
    const ta = taRef.current;
    if (!ta || content === null) return;
    const edit = insertLinkEdit(content, ta.selectionStart, ta.selectionEnd, t('linkText'));
    setContent(edit.content);
    placeCaret(edit.selectionStart, edit.selectionEnd);
  }, [content, t, placeCaret]);

  /** Shows what a save added, unless the person typed on meanwhile; the caret stays by the same words. */
  const showWritten = useCallback((sent: string, written: string) => {
    if (written === sent) return;
    setContent((shown) => (shown === sent ? written : shown));
    const field = taRef.current;
    if (!field || field.value !== sent || document.activeElement !== field) return;
    const added = firstDifference(sent, written);
    const moved = (caret: number) => (caret >= added ? caret + written.length - sent.length : caret);
    placeCaret(moved(field.selectionStart), moved(field.selectionEnd));
  }, [placeCaret]);

  const doSave = useCallback(async (overwrite = false) => {
    if (saving || content === null || baseTextRef.current === undefined || !dirty) return;
    if (legacyDraftConflict && !overwrite && !isGone) {
      setConflict(true);
      return;
    }
    setSaving(true);
    setSaveFailed(false);
    setError(null);
    try {
      // Saving over the file's change is asked for by name, and still refused if it changes once more.
      const written = onSaveAsNew
        ? await onSaveAsNew(doc.slug, content)
        : await onSave(doc.slug, content, overwrite ? await getDocContent(doc.slug) : baseTextRef.current);
      const shown = inLineFeeds(written);
      setAwaitingList(isGone);
      setConflict(false);
      // A text put aside is in no file yet: it outlives this save, unless it is the text just saved.
      const left = aside.filter((text) => text !== content);
      setAside(left);
      baseTextRef.current = written;
      fileTextRef.current = written;
      setSavedContent(shown);
      showWritten(content, shown);
      // The person may have typed on, or left, while the file was written: only the text now in it is let go of.
      const pending = pendingDraftRef.current;
      const kept = pending && draftAfterSave(pending.draft, content, written);
      pendingDraftRef.current = kept && pending ? { ...pending, draft: kept } : null;
      if (!kept) settleSavedDraft(vaultScope, doc.slug, content, written);
      setLegacyDraftConflict(false);
    } catch (caughtError) {
      // A rejected save (e.g. VaultConflictError) must not mark the buffer clean, so the poll guard
      // keeps the edits; show a localized message for conflicts.
      const messageKey = saveFailureMessageKey(caughtError);
      setConflict(messageKey === 'saveConflict');
      setSaveFailed(messageKey !== 'saveConflict');
      if (messageKey !== 'saveConflict') setError(
        messageKey
          ? { sentence: t(messageKey), detail: null }
          : failureCodeOf(caughtError) === 'write-refused'
            ? { sentence: t('saveRefused', { file: `${doc.slug}.md` }), detail: null }
            : failureSentence(caughtError, t('saveFailed')),
      );
    } finally {
      setSaving(false);
    }
  }, [aside, content, dirty, doc.slug, failureSentence, getDocContent, isGone, legacyDraftConflict, onSave, onSaveAsNew, saving, showWritten, t, vaultScope]);

  /** Puts another text of the same document on screen, at the place the two part when that is out of sight. */
  const showOtherText = useCallback((shown: string, next: string) => {
    const scrollTop = taRef.current?.scrollTop ?? 0;
    const parts = firstDifference(shown, next);
    setContent(next);
    placeCaret(parts, parts);
    intent.step(() => {
      const ta = taRef.current;
      if (!ta) return false;
      ta.scrollTop = scrollTop;
      const { top, lineHeight } = caretPoint(ta, parts);
      if (top < 0 || top + lineHeight > ta.clientHeight) scrollToOffset(ta, parts, 'middle');
      return true;
    });
  }, [intent, placeCaret]);

  const showFileText = useCallback(async () => {
    const mine = content;
    try {
      const text = await getDocContent(doc.slug);
      if (mine !== null && dirty) {
        asideMadeFromRef.current.set(mine, baseTextRef.current ?? UNKNOWN_TEXT);
        setAside((texts) => [mine, ...texts.filter((other) => other !== mine)]);
      }
      const shown = inLineFeeds(text);
      showOtherText(mine ?? '', shown);
      setSavedContent(shown);
      baseTextRef.current = text;
      fileTextRef.current = text;
      setLegacyDraftConflict(false);
      setConflict(false);
      setError(null);
    } catch (caughtError) {
      setError(failureSentence(caughtError, t('loadFailed')));
    }
  }, [content, dirty, doc.slug, failureSentence, getDocContent, showOtherText, t]);
  // It is still an edit of the text it was made from: to have looked at the file's newer text is no
  // word to save over it. Words typed over that text take the place of the one that comes back.
  const showAside = () => {
    const [back, ...rest] = aside;
    if (back === undefined || content === null) return;
    const madeFrom = asideMadeFromRef.current.get(back) ?? UNKNOWN_TEXT;
    if (dirty) asideMadeFromRef.current.set(content, baseTextRef.current ?? UNKNOWN_TEXT);
    showOtherText(content, back);
    setAside(dirty ? [...rest, content] : rest);
    baseTextRef.current = madeFrom;
    setConflict(madeFrom !== fileTextRef.current);
  };
  const discardAside = () => {
    setAside((texts) => texts.slice(1));
    setDiscardOpen(null);
  };

  const requestClose = useCallback(() => {
    if (saving) return;
    if (dirty || (isGone && aside.length > 0)) {
      setDiscardOpen('close');
      return;
    }
    onClose();
  }, [aside.length, dirty, isGone, onClose, saving]);

  const letGo = useCallback(() => {
    heldDraftRef.current = null;
    pendingDraftRef.current = null;
    clearEditorDraft(vaultScope, doc.slug);
  }, [doc.slug, vaultScope]);
  // A document in the folder keeps its draft in reach; one that is gone is asked about, as any form is.
  useUnsavedText(isGone && holdsWords, REPLACED_BY, { letGo });
  const discardChanges = useCallback(() => {
    const [other, ...rest] = aside;
    if (isGone && other !== undefined) {
      // No screen would lead back to the other text, so it takes the place of the one discarded.
      setContent(other);
      setAside(rest);
      setDiscardOpen(null);
      return;
    }
    pendingDraftRef.current = null;
    // Only what is on screen was asked about: a text put aside waits for the next opening.
    if (aside.length > 0 && savedContent !== null) {
      writeEditorDraft(vaultScope, { slug: doc.slug, title: doc.title, content: savedContent, diskContent: savedContent, diskMtime: loadedMtimeRef.current, updatedAt: Date.now(), aside });
    } else clearEditorDraft(vaultScope, doc.slug);
    setDiscardOpen(null);
    onClose();
  }, [aside, doc.slug, doc.title, isGone, onClose, savedContent, vaultScope]);

  /** The file read again while words are held: its change is told now, not at the save, and the words stay. */
  const onFileRead = useEffectEvent((text: string) => {
    // A save under way answers for the file itself.
    if (savingRef.current || baseTextRef.current === undefined) return;
    fileTextRef.current = text;
    const isChanged = text !== baseTextRef.current;
    const shown = inLineFeeds(text);
    if (dirtyRef.current && shown !== contentNowRef.current) {
      setConflict(isChanged || legacyDraftConflict);
      return;
    }
    if (!isChanged) return;
    // The screen shows the file, or the file now holds the very words on it.
    setContent(shown);
    setSavedContent(shown);
    baseTextRef.current = text;
    setConflict(false);
    setLegacyDraftConflict(false);
  });

  useEffect(() => {
    let cancelled = false;
    Promise.all([getDocContent(doc.slug), oldDraftsCarried(vaultScope)])
      .then(([text]) => {
        if (cancelled) return;
        // Data-loss guard: a poll gives `getDocContent` a new identity, and words typed since must stay.
        if (holdsWordsRef.current) {
          onFileRead(text);
          return;
        }
        const opened = resolveLoadedContent(readEditorDraft(vaultScope, doc.slug), text, doc.mtime);
        setContent(opened.content);
        setAside(opened.aside);
        setSavedContent(inLineFeeds(text));
        setLoadedSlug(doc.slug);
        loadedMtimeRef.current = opened.loadedMtime;
        baseTextRef.current = opened.loadedText;
        fileTextRef.current = text;
        setDebounced(opened.content);
        setLegacyDraftConflict(opened.legacyDraftConflict);
        setError(null);
        setConflict(opened.diskChangedSinceDraft);
        setAutocomplete(null);
      })
      .catch((caughtError) => {
        // With words held, a file that cannot be read is told at the save.
        if (cancelled || holdsWordsRef.current) return;
        const draft = readEditorDraft(vaultScope, doc.slug);
        setLoadedSlug(doc.slug);
        // The file left before it was read: the words that waited for it are still the person's.
        if (draft) {
          setContent(inLineFeeds(draft.content));
          setAside((draft.aside ?? []).map(inLineFeeds));
          setSavedContent(inLineFeeds(draft.diskContent));
          setDebounced(draft.content);
          loadedMtimeRef.current = draft.diskMtime;
          baseTextRef.current = draft.diskContent;
          return;
        }
        setContent(null);
        setSavedContent(null);
        setLegacyDraftConflict(false);
        setError(failureSentence(caughtError, t('loadFailed')));
      });
    return () => {
      cancelled = true;
    };
  }, [doc.mtime, doc.slug, failureSentence, getDocContent, t, vaultScope]);

  // After a clean save the baseline advances with the refreshed mtime; external changes while dirty
  // are never absorbed.
  useEffect(() => {
    if (!dirty && loadedSlug === doc.slug) {
      loadedMtimeRef.current = doc.mtime;
    }
  }, [dirty, doc.mtime, doc.slug, loadedSlug]);

  useEffect(() => {
    if (!dirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  // An Undo pressed elsewhere must not take the file from under these words. A document made anew stays
  // held until the folder lists it, or the screen would close it as gone right after its save.
  const holdsDocument = holdsWords || isAwaitingList;
  useEffect(() => (holdsDocument ? holdEditorText(vaultScope, doc.slug) : undefined), [holdsDocument, doc.slug, vaultScope]);

  // Leaving for another Library tab keeps the last keystroke before the draft debounce elapses;
  // disk writes still need Save.
  useEffect(() => () => {
    const pending = pendingDraftRef.current;
    if (pending) writeEditorDraft(pending.vaultScope, pending.draft);
    pendingDraftRef.current = null;
  }, []);
  useEffect(() => registerOpenEditor(vaultScope, doc.slug, { draft: () => heldDraftRef.current, place: () => placeIn(taRef.current) }), [doc.slug, vaultScope]);

  useEffect(() => {
    if (content === null || savedContent === null || loadedSlug !== doc.slug) return;
    if (!holdsWords) {
      heldDraftRef.current = null;
      pendingDraftRef.current = null;
      clearEditorDraft(vaultScope, doc.slug);
      return;
    }
    // The draft records the text the edit was made from, not the disk shown beside a conflict.
    const draft: EditorDraft = {
        slug: doc.slug,
        title: doc.title,
        content,
        diskContent: baseTextRef.current ?? savedContent,
        diskMtime: loadedMtimeRef.current,
        updatedAt: Date.now(),
        ...(aside.length > 0 ? { aside } : {}),
    };
    heldDraftRef.current = draft;
    pendingDraftRef.current = { vaultScope, draft };
    const handle = afterRest(() => {
      const pending = pendingDraftRef.current;
      if (pending) writeEditorDraft(pending.vaultScope, pending.draft);
      pendingDraftRef.current = null;
    }, 250);
    return () => handle();
  }, [aside, content, doc.slug, doc.title, holdsWords, loadedSlug, savedContent, vaultScope]);

  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (discardOpen !== null) return;
    if (!(e.metaKey || e.ctrlKey)) return;
    const k = e.key.toLowerCase();
    if (k === 's') {
      e.preventDefault();
      void doSave();
    } else if (k === 'b') {
      e.preventDefault();
      wrapSelection('**');
    } else if (k === 'i') {
      e.preventDefault();
      wrapSelection('*');
    } else if (k === 'k' && !e.shiftKey) {
      e.preventDefault();
      insertLink();
    }
  });
  useEffect(() => {
    const handler = (e: KeyboardEvent) => onShortcut(e);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useScreenEscape(discardOpen === null, requestClose);

  const caretPlacedForRef = useRef<string | null>(null);
  useEffect(() => {
    const ta = taRef.current;
    if (loadedSlug !== doc.slug || content === null || !ta || caretPlacedForRef.current === doc.slug) return;
    caretPlacedForRef.current = doc.slug;
    ta.focus({ preventScroll: true });
    const bodyStart = bodyStartOffset(content);
    if (openAtLine === 'fields') {
      const offset = fieldsEndOffset(content);
      ta.setSelectionRange(offset, offset);
      scrollToOffset(ta, offset, 'middle');
      return;
    }
    if (openAtLine !== null) {
      const { start, end } = lineRange(content, openAtLine);
      ta.setSelectionRange(start, end);
      // The text stands from its first line, as it opens without a fault, where that shows the line too.
      if (start >= bodyStart) scrollToOffset(ta, bodyStart, 'top');
      const { top, lineHeight } = caretPoint(ta, start);
      if (start < bodyStart || top + 2 * lineHeight > ta.clientHeight) scrollToOffset(ta, start, 'middle');
      return;
    }
    // The words that came back are the ones the place was kept in; the file's own open at their start.
    const kept = content === savedContent ? null : keptEditorPlace(vaultScope, doc.slug);
    const start = kept?.selectionStart ?? firstEmptySectionOffset(content, bodyStart) ?? bodyStart;
    ta.setSelectionRange(start, kept?.selectionEnd ?? start);
    if (kept) ta.scrollTop = kept.scrollTop;
    // The head can fill a small window: the text a person came to write stands first.
    else scrollToOffset(ta, bodyStart, 'top');
  }, [content, doc.slug, loadedSlug, openAtLine, savedContent, vaultScope]);
  // A layout effect, since the textarea is gone by the time an ordinary one is cleaned up.
  useLayoutEffect(() => () => {
    const place = placeIn(taRef.current);
    if (place) keepEditorPlace(vaultScope, doc.slug, place);
  }, [doc.slug, vaultScope]);

  const loading = loadedSlug !== doc.slug;
  // The app moving the document itself takes it away for a moment too.
  const showGone = useDelayedVisible(isGone && !isAwaitingList);
  /* Deferred like the viewer's skeleton so switching documents does not flash it for a frame. */
  const showSkeleton = useDelayedVisible(loading || content === null);
  if (!loading && error && content === null) {
    return (
      <div
        className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center"
        data-failure-detail={error.detail ?? undefined}
      >
        {/* The sentence is the reader's; the English cause stays on `data-failure-detail`. */}
        <div className="text-body text-[color:var(--color-text-tertiary)]">
          {error.sentence}
        </div>
        <Chip
          onClick={requestClose}
          className="mt-2 hover:border-[color:var(--color-indigo-line-a32)] hover:text-[color:var(--color-text-primary)]"
        >
          {t('close')}
        </Chip>
      </div>
    );
  }
  if (loading || content === null) {
    if (!showSkeleton) return <div className="p-8" aria-hidden />;
    return (
      <div className="flex flex-col gap-3 p-8" role="status" aria-label={t('loadingLabel')}>
        <div className="h-3 w-2/3 animate-pulse rounded-micro bg-[color:var(--color-border-soft)]" aria-hidden />
        <div className="h-3 w-5/6 animate-pulse rounded-micro bg-[color:var(--color-overlay-2)]" aria-hidden />
        <div className="h-3 w-1/2 animate-pulse rounded-micro bg-[color:var(--color-overlay-2)]" aria-hidden />
      </div>
    );
  }
  return (
    <div className="motion-swap-in flex h-full flex-col">
      <Dialog open={discardOpen !== null} onClose={() => setDiscardOpen(null)} labelledBy="docs-discard-title" size="sm">
        <h2 id="docs-discard-title" className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {t(discardAsked === 'aside' ? 'asideDiscardConfirm' : 'discardConfirm')}
        </h2>
        {discardAsked === 'aside' && askedText !== null ? (
          <p data-testid="docs-discard-text" className="mt-3 line-clamp-6 rounded-card bg-[color:var(--color-overlay-2)] px-3 py-2 font-mono text-label leading-prose whitespace-pre-wrap [overflow-wrap:anywhere] text-[color:var(--color-text-secondary)]">
            {askedText}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDiscardOpen(null)}>{t('discardKeep')}</Button>
          <Button variant="primary" onClick={discardAsked === 'aside' ? discardAside : discardChanges}>{t(discardAsked === 'aside' ? 'asideDiscard' : 'discardAction')}</Button>
        </div>
      </Dialog>
      <EditorBar
        state={saveStateOf({ saving, dirty, failed: saveFailed })}
        preview={preview}
        onTogglePreview={() => setPreview((v) => !v)}
        goneText={showGone ? content : null}
        onSave={() => void doSave()}
        onClose={requestClose}
        onWrapSelection={wrapSelection}
        onPrefixLine={prefixLine}
        onInsertLink={insertLink}
      />
      {error ? (
        <div
          className="mx-4 mb-3 break-keep rounded-card bg-[color:var(--color-danger-a08)] px-4 py-1.5 text-label leading-label text-[color:var(--color-danger-text-strong)]"
          aria-live="polite"
          data-failure-detail={error.detail ?? undefined}
        >
          {error.sentence}
        </div>
      ) : null}
      {showGone ? <EditorGoneBar /> : null}
      <EditorConflictBar
        conflict={conflict && !isGone}
        dirty={dirty}
        saving={saving}
        aside={aside.length}
        onShowFile={() => void showFileText()}
        onSaveMine={() => void doSave(true)}
        onShowAside={showAside}
        onDiscardAside={() => setDiscardOpen('aside')}
      />
      {title === undefined ? null : (
        <h2
          data-testid="docs-editor-title"
          title={title}
          className={cn(DOCUMENT_COLUMN, 'mt-4 line-clamp-2 w-full flex-none text-balance text-display leading-[1.875rem] font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]', note ? null : 'mb-4')}
        >
          {title}
        </h2>
      )}
      {note ? (
        <div role="status" className="mx-auto mt-5 mb-3 w-full max-w-[var(--measure-doc-column)] flex-none">
          <DocumentBand mark={note.mark} dense data-testid="docs-editor-note">
            <p className="break-keep text-pretty">{note.text}</p>
          </DocumentBand>
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1">
        <div
          className={`relative min-h-0 [container-type:size] ${
            preview ? 'ml-4 mb-4 w-[calc(50%-1rem)]' : 'mx-4 mb-4 flex-1'
          }`}
        >
          <textarea
            ref={taRef}
            aria-label={t('textareaAriaLabel')}
            value={content}
            onChange={(e) => {
              const next = e.target.value;
              setContent(next);
              if (allDocs) followMention(next, e.target.selectionStart);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && isImeComposing(e)) return;
              if (pendingMention) {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  // Dismissing the picker must not reach the window-level Escape handler, which
                  // would close the editor.
                  e.stopPropagation();
                  setPendingMention(null);
                  return;
                }
                const index = MENTION_RELATIONS.findIndex((r) => r.id === pendingRelation);
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const step = e.key === 'ArrowDown' ? 1 : -1;
                  const next = cycleIndex(index, step, MENTION_RELATIONS.length);
                  setPendingRelation(MENTION_RELATIONS[next].id);
                  return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault();
                  applyMentionRelation(pendingRelation);
                  return;
                }
                return;
              }
              if (!autocomplete) return;
              if (acMatches.length === 0) {
                // Closable even with no results, so the user can keep writing.
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  closeMentionList();
                }
                return;
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setAutocomplete((ac) =>
                  ac
                    ? { ...ac, active: cycleIndex(ac.active, 1, acMatches.length) }
                    : ac,
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setAutocomplete((ac) =>
                  ac
                    ? { ...ac, active: cycleIndex(ac.active, -1, acMatches.length) }
                    : ac,
                );
              } else if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                const pick = acMatches[autocomplete.active];
                if (!pick) return;
                pickMentionTarget(pick);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeMentionList();
              }
            }}
            onKeyUp={(e) => {
              if (allDocs) followMention(e.currentTarget.value, e.currentTarget.selectionStart);
            }}
            spellCheck={false}
            className="absolute inset-0 size-full resize-none rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-[calc(max(0px,(100%_-_var(--measure-doc-column))/2)_+_var(--measure-doc-gutter)_-_1px)] pt-3 pb-[max(2.5rem,calc(100cqh_-_3rem))] font-mono text-body leading-body-lg text-[color:var(--color-text-secondary)] outline-none"
          />
          {heldAutocomplete ? (
            <MentionTargetMenu
              held={heldAutocomplete}
              open={acOpen}
              at={menuAt}
              onHover={(index) =>
                setAutocomplete((ac) =>
                  ac ? { ...ac, active: index } : ac,
                )
              }
              onPick={pickMentionTarget}
            />
          ) : null}
          {mentionNotice ? (
            <p
              role="status"
              aria-live="polite"
              data-testid="editor-mention-notice"
              className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-chip border border-[color:var(--color-indigo-line-a32)] bg-[color:var(--color-surface-deep-a98)] px-2 py-1 text-label text-[color:var(--color-text-secondary)]"
            >
              {mentionNotice === 'added'
                ? t('mentionRelationAdded')
                : mentionNotice === 'failed'
                  ? t('mentionRelationFailed')
                  : t('mentionRelationExists')}
            </p>
          ) : null}
          {pendingMention ? (
            <MentionRelationMenu
              target={pendingMention.doc}
              selected={pendingRelation}
              at={menuAt}
              onHover={setPendingRelation}
              onPick={applyMentionRelation}
            />
          ) : null}
        </div>
        {preview ? <EditorPreview body={previewBody} /> : null}
      </div>
    </div>
  );
}
