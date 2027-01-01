import { act, cleanup, fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IntlProvider } from 'use-intl';
import koMessages from '../../../../messages/ko.json';
import { documentDraftScope, documentsWithUnsavedText, editorHoldsText, type VaultDoc } from '@/entities/docs-vault';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import { dropUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { VaultSwitchChip } from '@/features/vault-switch';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { DocsVaultEditor } from './DocsVaultEditor';

// Wrapped in the use-intl provider so useTranslations does not throw; Korean copy assertions use
// the ko messages.
function render(ui: React.ReactElement) {
  return rtlRender(
    <IntlProvider locale="ko" messages={koMessages}>
      {ui}
    </IntlProvider>,
  );
}

const doc: VaultDoc = {
  slug: 'ARCHITECTURE',
  path: 'docs/ARCHITECTURE.md',
  title: 'Architecture',
  description: 'Architecture doc',
  tags: ['architecture'],
  frontmatter: {},
  updatedAt: '2026-04-23',
  linksOut: [],
};

/**
 * Draft keys include the vault scope, or same-named files in different folders overwrite each
 * other's drafts.
 */
const VAULT_SCOPE = 'test-vault';
const draftKey = `ontology-atlas:docs-vault-editor-draft:${VAULT_SCOPE}:${doc.slug}`;

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.useRealTimers();
});

const saveState = () => screen.getByTestId('docs-save-state');
/** A save that lands as it was sent. */
const saves = () => vi.fn(async (_slug: string, content: string, _seen: string) => content);

describe('DocsVaultEditor', () => {
  it('retains the last edit when leaving before the draft debounce fires', async () => {
    const onSave = vi.fn();
    const view = render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'original'} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.change(await screen.findByDisplayValue('original'), { target: { value: 'last keystroke' } });
    view.unmount();
    expect(JSON.parse(window.localStorage.getItem(draftKey)!)).toMatchObject({ content: 'last keystroke', diskContent: 'original', slug: doc.slug });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('names the file a refused save did not write, and keeps saying it', async () => {
    const onSave = vi.fn().mockRejectedValue(codedFailure('write-refused', `${doc.slug}.md`));
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'original'} onSave={onSave} onClose={vi.fn()} />);
    const field = await screen.findByDisplayValue('original');
    fireEvent.change(field, { target: { value: 'typed' } });
    fireEvent.keyDown(field, { key: 's', metaKey: true });
    expect(await screen.findByText(/ARCHITECTURE\.md 파일에 저장하지 못했어요/)).toBeInTheDocument();
    expect(field).toHaveValue('typed');
  });

  it('comes back to unsaved words with the caret where it was left', async () => {
    const editor = () => <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'original'} onSave={vi.fn()} onClose={vi.fn()} />;
    const view = render(editor());
    const field = await screen.findByDisplayValue<HTMLTextAreaElement>('original');
    fireEvent.change(field, { target: { value: 'first words, last words' } });
    field.setSelectionRange(5, 11);
    view.unmount();
    render(editor());
    const back = await screen.findByDisplayValue<HTMLTextAreaElement>('first words, last words');
    // The caret is placed in an effect after the text is drawn.
    await waitFor(() => expect([back.selectionStart, back.selectionEnd]).toEqual([5, 11]));
    expect(back).toHaveFocus();
    expect(saveState()).toHaveTextContent('저장하지 않음');
  });

  it('is known to hold unsaved words from the first keystroke until they are saved, closed or not', async () => {
    const editor = (onSave = vi.fn()) => <DocsVaultEditor vaultScope={documentDraftScope('/Users/me/shop')} doc={doc} getDocContent={async () => 'original'} onSave={onSave} onClose={vi.fn()} />;
    const holds = () => editorHoldsText('/Users/me/shop', `${doc.slug}.md`);
    const view = render(editor());
    const field = await screen.findByDisplayValue('original');
    expect(holds()).toBe(false);
    fireEvent.change(field, { target: { value: 'typed' } });
    expect(holds()).toBe(true);
    view.unmount();
    expect(holds()).toBe(true);
    expect(editorHoldsText('/Users/me/other', `${doc.slug}.md`)).toBe(false);
    expect(documentsWithUnsavedText('/Users/me/shop')).toEqual([doc.slug]);
    render(editor(saves()));
    const back = await screen.findByDisplayValue('typed');
    // The text is drawn before the effects that take Command S; the caret is placed by the last of them.
    await waitFor(() => expect(back).toHaveFocus());
    fireEvent.keyDown(back, { key: 's', metaKey: true });
    await waitFor(() => expect(holds()).toBe(false));
  });

  it('saves the words that came back when the save is pressed the moment they show', async () => {
    const first = render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'original'} onSave={saves()} onClose={vi.fn()} />);
    fireEvent.change(await screen.findByDisplayValue('original'), { target: { value: 'typed' } });
    first.unmount();
    const onSave = saves();
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'original'} onSave={onSave} onClose={vi.fn()} />);
    let pressed = false;
    await waitFor(() => {
      const field = screen.getByDisplayValue('typed');
      if (!pressed) field.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true }));
      pressed = true;
    });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(doc.slug, 'typed', 'original'));
  });

  it('shows the uid line a save gave a hand-written concept, keeps the caret by its word, and saves again over it', async () => {
    let disk = '---\nkind: element\n---\nWords';
    const onSave = vi.fn(async (_slug: string, content: string, seen: string) => {
      if (seen !== disk) throw Object.assign(new Error('changed'), { name: 'VaultConflictError' });
      disk = content.includes('uid: ') ? content : content.replace('kind: element\n', 'kind: element\nuid: a\n');
      return disk;
    });
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => disk} onSave={onSave} onClose={vi.fn()} />);
    const field = await screen.findByRole<HTMLTextAreaElement>('textbox');
    await waitFor(() => expect(field.value).toBe(disk));
    field.focus();
    fireEvent.change(field, { target: { value: `${disk} more` } });
    field.setSelectionRange(field.value.length - 4, field.value.length - 4);
    fireEvent.keyDown(field, { key: 's', metaKey: true });
    await waitFor(() => expect(field.value).toBe('---\nkind: element\nuid: a\n---\nWords more'));
    await waitFor(() => expect(field.value.slice(field.selectionStart)).toBe('more'));
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
    fireEvent.change(field, { target: { value: `${field.value} still` } });
    fireEvent.keyDown(field, { key: 's', metaKey: true });
    await waitFor(() => expect(disk).toMatch(/uid: a\n---\nWords more still$/));
    expect(screen.queryByTestId('editor-conflict')).toBeNull();
  });

  it('keeps words typed while a save finishes when the editor is left before it does', async () => {
    let finish!: () => void;
    const onSave = (_slug: string, content: string) => new Promise<string>((resolve) => { finish = () => resolve(content); });
    const view = render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'initial'} onSave={onSave} onClose={vi.fn()} />);
    const field = await screen.findByDisplayValue('initial');
    fireEvent.change(field, { target: { value: 'saved' } });
    fireEvent.keyDown(field, { key: 's', metaKey: true });
    fireEvent.change(field, { target: { value: 'saved, and more' } });
    view.unmount();
    await act(async () => finish());
    expect(JSON.parse(window.localStorage.getItem(draftKey)!)).toMatchObject({ content: 'saved, and more', diskContent: 'saved' });
  });

  it('leaves nothing behind when the words over a gone file are discarded right after the last one', async () => {
    render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'original'} onSave={vi.fn()} onSaveAsNew={vi.fn()} onClose={vi.fn()} />,
    );
    const field = await screen.findByDisplayValue('original');
    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'never saved' } });
      act(() => dropUnsavedText());
      // The screen that was left stays drawn while the next one fades in.
      act(() => void vi.advanceTimersByTime(1_000));
      expect(window.localStorage.getItem(draftKey)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the words over a file that is gone, to copy or to save as a new document', async () => {
    const copied = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copied } });
    const onSaveAsNew = vi.fn(async (_slug: string, content: string) => content);
    const editor = (gone: boolean) => (
      <IntlProvider locale="ko" messages={koMessages}>
        <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'original'} onSave={vi.fn()} onSaveAsNew={gone ? onSaveAsNew : null} onClose={vi.fn()} />
      </IntlProvider>
    );
    const view = rtlRender(editor(false));
    fireEvent.change(await screen.findByDisplayValue('original'), { target: { value: 'mine' } });
    expect(screen.queryByTestId('editor-gone')).toBeNull();
    view.rerender(editor(true));
    expect(await screen.findByTestId('editor-gone')).toHaveTextContent('문서가 폴더에 없어요.');
    expect(screen.getByRole('textbox')).toHaveValue('mine');
    fireEvent.click(screen.getByRole('button', { name: '복사' }));
    await waitFor(() => expect(copied).toHaveBeenCalledWith('mine'));
    // The one place that saves holds what can be done now, and the shortcut does the same.
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull();
    expect(screen.getByRole('button', { name: '새 문서로 저장' })).toHaveTextContent(`${commandKey()}S`);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 's', metaKey: true });
    await waitFor(() => expect(onSaveAsNew).toHaveBeenCalledWith(doc.slug, 'mine'));
    await waitFor(() => expect(window.localStorage.getItem(draftKey)).toBeNull());
  });

  it('shows a Windows file in plain lines, and is not edited until a word is', async () => {
    const onSave = saves();
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'one\r\ntwo\r\n'} onSave={onSave} onClose={vi.fn()} />);
    const field = await screen.findByRole<HTMLTextAreaElement>('textbox');
    await waitFor(() => expect(field.value).toBe('one\ntwo\n'));
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
    fireEvent.change(field, { target: { value: 'one\ntwos\n' } });
    fireEvent.keyDown(field, { key: 's', metaKey: true });
    // Judged against the file's exact text; the write puts its line endings back.
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(doc.slug, 'one\ntwos\n', 'one\r\ntwo\r\n'));
  });

  it('leaves what was typed while the save ran', async () => {
    let finish!: (written: string) => void;
    const onSave = () => new Promise<string>((resolve) => { finish = resolve; });
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'initial'} onSave={onSave} onClose={vi.fn()} />);
    const field = await screen.findByDisplayValue('initial');
    fireEvent.change(field, { target: { value: 'updated' } });
    fireEvent.keyDown(field, { key: 's', metaKey: true });
    fireEvent.change(field, { target: { value: 'updated and more' } });
    await act(async () => finish('uid: a\nupdated'));
    expect(field).toHaveValue('updated and more');
    expect(screen.getByRole('button', { name: '저장' })).toBeEnabled();
  });

  it('says one word while the save is pending and offers no second save', async () => {
    let finish!: () => void;
    const pendingSave = new Promise<string>((resolve) => { finish = () => resolve('updated'); });
    const onSave = vi.fn(() => pendingSave);
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'initial'} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.change(await screen.findByDisplayValue('initial'), { target: { value: 'updated' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(saveState()).toHaveTextContent('저장 중');
    const save = screen.getByRole('button', { name: '저장' });
    expect(save).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(saveState()).toHaveTextContent('저장됨');
  });

  it('says the save failed until the words are in the file', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error('EIO')).mockImplementation(async (_slug: string, content: string) => content);
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'initial'} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.change(await screen.findByDisplayValue('initial'), { target: { value: 'updated' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(saveState()).toHaveTextContent('저장하지 못함'));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(saveState()).toHaveTextContent('저장됨'));
  });

  it('opens on the line it is sent to, selected, and keeps the note in view over the text', async () => {
    const text = '---\nkind: capability\ncapabilities: [a, b\n---\n\nBody';
    render(
      <DocsVaultEditor
        vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => text} onSave={vi.fn()} onClose={vi.fn()}
        openAtLine={3} note={{ mark: 'fault', text: 'Line 3 opens [ and never closes it' }}
      />,
    );
    const field = await screen.findByLabelText<HTMLTextAreaElement>('마크다운 편집기');
    await waitFor(() => expect(text.slice(field.selectionStart, field.selectionEnd)).toBe('capabilities: [a, b'));
    expect(screen.getByTestId('docs-editor-note')).toHaveTextContent('Line 3 opens [ and never closes it');
    expect(within(screen.getByTestId('docs-editor-note')).queryByRole('button')).toBeNull();
  });

  it.each([
    ['---\ntitle: Plan\n---\n\n# Plan\n\n---\n\nMore', '\n---\n\n# Plan\n\n---\n\nMore'],
    ['# Plan', '# Plan'],
  ])('stands where a missing property is added', async (text, after) => {
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => text} onSave={vi.fn()} onClose={vi.fn()} openAtLine="fields" />);
    const field = await screen.findByLabelText<HTMLTextAreaElement>('마크다운 편집기');
    await waitFor(() => expect(text.slice(field.selectionStart)).toBe(after));
    expect(field.selectionEnd).toBe(field.selectionStart);
  });

  it('saves edited content and shows saved feedback', async () => {
    const onSave = saves();
    render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE}
        doc={doc}
        getDocContent={async () => 'initial'}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );

    const editor = await screen.findByDisplayValue('initial');
    fireEvent.change(editor, { target: { value: 'updated' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(doc.slug, 'updated', 'initial'),
    );
    await waitFor(() => expect(window.localStorage.getItem(draftKey)).toBeNull());
    await waitFor(() => expect(saveState()).toHaveTextContent('저장됨'));
  });

  it('opens with the caret on the first prose line, ready to type', async () => {
    render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE}
        doc={doc}
        getDocContent={async () => '---\nkind: capability\n---\n\nBody'}
        onSave={saves()}
        onClose={vi.fn()}
      />,
    );

    const editor = (await screen.findByLabelText('마크다운 편집기')) as HTMLTextAreaElement;
    await waitFor(() => expect(document.activeElement).toBe(editor));
    expect(editor.value.slice(editor.selectionStart)).toBe('Body');
  });

  it('says in one place whether the words are in the file', async () => {
    render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE}
        doc={doc}
        getDocContent={async () => 'initial'}
        onSave={saves()}
        onClose={vi.fn()}
      />,
    );

    const editor = await screen.findByDisplayValue('initial');
    expect(saveState()).toHaveTextContent('저장됨');

    fireEvent.change(editor, { target: { value: 'unsaved draft' } });

    expect(saveState()).toHaveTextContent('저장하지 않음');
    await waitFor(() => expect(window.localStorage.getItem(draftKey)).toContain('unsaved draft'));
    // A kept draft is still not the file.
    expect(saveState()).toHaveTextContent('저장하지 않음');

    fireEvent.change(editor, { target: { value: 'initial' } });

    expect(saveState()).toHaveTextContent('저장됨');
    await waitFor(() => expect(window.localStorage.getItem(draftKey)).toBeNull());
  });

  it('says at once that the file changed under typed words, and takes it back when the file does', async () => {
    const at = (disk: string) => (
      <IntlProvider locale="ko" messages={koMessages}>
        <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => disk} onSave={vi.fn()} onClose={vi.fn()} />
      </IntlProvider>
    );
    const { rerender } = rtlRender(at('initial'));
    fireEvent.change(await screen.findByDisplayValue('initial'), { target: { value: 'mine' } });
    expect(screen.queryByTestId('editor-conflict')).toBeNull();
    rerender(at('theirs'));
    expect(await screen.findByTestId('editor-conflict')).toBeInTheDocument();
    expect(screen.getByLabelText('마크다운 편집기')).toHaveValue('mine');
    rerender(at('initial'));
    await waitFor(() => expect(screen.queryByTestId('editor-conflict')).toBeNull());
    // The same words written outside leave nothing to save.
    rerender(at('mine'));
    await waitFor(() => expect(screen.getByRole('button', { name: '저장' })).toBeDisabled());
    expect(screen.queryByTestId('editor-conflict')).toBeNull();
  });

  it('keeps the text a draft was made from when the draft is rewritten after the disk moved on', async () => {
    const onSave = saves();
    const editorOver = (mtime: number, diskText: string) => (
      <DocsVaultEditor vaultScope={VAULT_SCOPE}
        doc={{ ...doc, mtime }}
        getDocContent={async () => diskText}
        onSave={onSave}
        onClose={vi.fn()}
      />
    );
    const first = render(editorOver(1000, 'initial'));
    fireEvent.change(await screen.findByDisplayValue('initial'), { target: { value: 'my edit' } });
    await waitFor(() => expect(window.localStorage.getItem(draftKey)).toContain('my edit'));
    first.unmount();

    // Reopened over an agent's edit, the draft is typed into again and rewritten.
    const second = render(editorOver(2000, 'external agent edit'));
    fireEvent.change(await screen.findByDisplayValue('my edit'), { target: { value: 'my edit, longer' } });
    await waitFor(() => expect(window.localStorage.getItem(draftKey)).toContain('my edit, longer'));
    second.unmount();

    render(editorOver(2000, 'external agent edit'));
    await screen.findByDisplayValue('my edit, longer');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(doc.slug, 'my edit, longer', 'initial'),
    );
  });

  it('does not clobber edits when a clean re-fetch resolves AFTER the user starts typing', async () => {
    let resolveFetch: ((v: string) => void) | undefined;
    const { rerender } = render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'initial'} onSave={vi.fn()} onClose={vi.fn()} />,
    );
    await screen.findByDisplayValue('initial'); // mounted, clean
    // a poll starts a NEW (clean) re-fetch that hasn't resolved yet
    rerender(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocsVaultEditor vaultScope={VAULT_SCOPE}
          doc={doc}
          getDocContent={() => new Promise<string>((r) => { resolveFetch = r; })}
          onSave={vi.fn()}
          onClose={vi.fn()}
        />
      </IntlProvider>,
    );
    // user types WHILE that fetch is in flight
    fireEvent.change(screen.getByDisplayValue('initial'), { target: { value: 'typed mid-fetch' } });
    // the in-flight clean fetch now resolves with stale disk content
    resolveFetch?.('STALE DISK CONTENT');
    await waitFor(() =>
      expect(screen.getByDisplayValue('typed mid-fetch')).toBeInTheDocument(),
    );
    expect(screen.queryByDisplayValue('STALE DISK CONTENT')).not.toBeInTheDocument();
  });

  it('still reflects an external change when the editor is NOT dirty (clean re-fetch)', async () => {
    const { rerender } = render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'initial'} onSave={vi.fn()} onClose={vi.fn()} />,
    );
    await screen.findByDisplayValue('initial');
    // clean editor (no edits) — a poll bringing new content SHOULD reflect it.
    rerender(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'fresh from disk'} onSave={vi.fn()} onClose={vi.fn()} />
      </IntlProvider>,
    );
    await waitFor(() =>
      expect(screen.getByDisplayValue('fresh from disk')).toBeInTheDocument(),
    );
  });

  // Data-loss guard: a save rejected by VaultConflictError must keep the buffer dirty and show a
  // localized conflict message, so the next poll cannot overwrite the edits.
  it('keeps edits dirty (and a poll cannot clobber) when the save is rejected by a conflict', async () => {
    const conflict = Object.assign(new Error('Vault conflict — external change'), {
      name: 'VaultConflictError',
    });
    const onSave = vi.fn().mockRejectedValue(conflict);
    const { rerender } = render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'initial'} onSave={onSave} onClose={vi.fn()} />,
    );
    const editor = await screen.findByDisplayValue('initial');
    fireEvent.change(editor, { target: { value: 'my unsaved edits' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());

    // Rejected save: no phantom "Saved"; the conflict message shows once the rejection settles.
    expect(await screen.findByText(koMessages.vaultWidgets.editor.saveConflict)).toBeInTheDocument();
    expect(saveState()).toHaveTextContent('저장하지 않음');

    // buffer must still be dirty → a subsequent poll re-fetch must not clobber it
    rerender(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'DISK VERSION'} onSave={onSave} onClose={vi.fn()} />
      </IntlProvider>,
    );
    await waitFor(() =>
      expect(screen.getByDisplayValue('my unsaved edits')).toBeInTheDocument(),
    );
    expect(screen.queryByDisplayValue('DISK VERSION')).not.toBeInTheDocument();
  });

  it('shows the file\'s new text after a conflict, gives the person\'s own back, and saves it only when asked', async () => {
    const words = koMessages.vaultWidgets.editor;
    let disk = 'initial';
    const onSave = vi.fn(async (_slug: string, content: string, seen: string) => {
      if (seen !== disk) throw Object.assign(new Error('changed'), { name: 'VaultConflictError' });
      disk = content;
      return content;
    });
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => disk} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.change(await screen.findByDisplayValue('initial'), { target: { value: 'mine' } });
    disk = 'theirs';
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    fireEvent.click(await screen.findByRole('button', { name: words.conflictTakeFile }));
    const theirs = await screen.findByDisplayValue<HTMLTextAreaElement>('theirs');
    await waitFor(() => expect(theirs.selectionStart, 'the caret stands where the two part').toBe(0));
    fireEvent.click(screen.getByRole('button', { name: words.conflictBackToMine }));
    expect(screen.getByDisplayValue('mine')).toBeInTheDocument();
    expect(screen.getByTestId('editor-conflict'), 'the newer text is still in the file').toHaveTextContent(words.saveConflict);
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    expect(disk, 'to have looked at the newer text is no word to save over it').toBe('theirs');
    disk = 'theirs again';
    fireEvent.click(await screen.findByRole('button', { name: words.conflictKeepMine }));
    await waitFor(() => expect(disk).toBe('mine'));
    await waitFor(() => expect(screen.queryByTestId('editor-conflict')).not.toBeInTheDocument());
  });

  it('keeps the person\'s own text beside the file\'s through leaving and coming back', async () => {
    const words = koMessages.vaultWidgets.editor;
    let disk = 'initial';
    const onSave = async (_slug: string, content: string, seen: string) => {
      if (seen !== disk) throw Object.assign(new Error('changed'), { name: 'VaultConflictError' });
      return content;
    };
    const open = () => render(<DocsVaultEditor vaultScope={documentDraftScope('/Users/me/shop')} doc={doc} getDocContent={async () => disk} onSave={onSave} onClose={vi.fn()} />);
    const first = open();
    fireEvent.change(await screen.findByDisplayValue('initial'), { target: { value: 'mine' } });
    disk = 'theirs';
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    fireEvent.click(await screen.findByRole('button', { name: words.conflictTakeFile }));
    expect(await screen.findByDisplayValue('theirs')).toBeInTheDocument();
    expect(documentsWithUnsavedText('/Users/me/shop')).toEqual([doc.slug]);
    first.unmount();

    disk = 'theirs, once more';
    const second = open();
    expect(await screen.findByDisplayValue('theirs, once more')).toBeInTheDocument();
    // What they then type over the file's text is kept as well as their own.
    fireEvent.change(screen.getByDisplayValue('theirs, once more'), { target: { value: 'theirs, edited' } });
    second.unmount();

    open();
    expect(await screen.findByDisplayValue('theirs, edited')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: words.asideShow }));
    expect(screen.getByDisplayValue('mine')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: words.asideShow }));
    expect(screen.getByDisplayValue('theirs, edited')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: words.conflictKeepMine }), 'made from the text the file still holds').toBeNull();
  });

  it('still says the file is newer than the text that came back, once the editor is opened again', async () => {
    const words = koMessages.vaultWidgets.editor;
    let disk = 'initial';
    const onSave = vi.fn(async (_slug: string, content: string, seen: string) => {
      if (seen !== disk) throw Object.assign(new Error('changed'), { name: 'VaultConflictError' });
      disk = content;
      return content;
    });
    const open = () => render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => disk} onSave={onSave} onClose={vi.fn()} />);
    const first = open();
    fireEvent.change(await screen.findByDisplayValue('initial'), { target: { value: 'mine' } });
    disk = 'theirs';
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    fireEvent.click(await screen.findByRole('button', { name: words.conflictTakeFile }));
    await screen.findByDisplayValue('theirs');
    first.unmount();
    const second = open();
    await screen.findByDisplayValue('theirs');
    fireEvent.click(screen.getByRole('button', { name: words.conflictBackToMine }));
    second.unmount();
    open();
    expect(await screen.findByDisplayValue('mine')).toBeInTheDocument();
    expect(screen.getByTestId('editor-conflict')).toHaveTextContent(words.saveConflict);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: '저장' })));
    expect(disk).toBe('theirs');
  });

  it('puts nothing aside when what is on screen is the file\'s earlier text', async () => {
    const words = koMessages.vaultWidgets.editor;
    let disk = 'initial';
    const onSave = async () => {
      throw Object.assign(new Error('changed'), { name: 'VaultConflictError' });
    };
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => disk} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.change(await screen.findByDisplayValue('initial'), { target: { value: 'mine' } });
    disk = 'theirs';
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await screen.findByRole('button', { name: words.conflictTakeFile });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'initial' } });
    fireEvent.click(screen.getByRole('button', { name: words.conflictTakeFile }));
    expect(await screen.findByDisplayValue('theirs')).toBeInTheDocument();
    expect(screen.queryByTestId('editor-conflict')).toBeNull();
  });

  it('keeps a text put aside through a save and a second conflict, until it is discarded by name', async () => {
    const words = koMessages.vaultWidgets.editor;
    let disk = 'initial';
    const onSave = async (_slug: string, content: string, seen: string) => {
      if (seen !== disk) throw Object.assign(new Error('changed'), { name: 'VaultConflictError' });
      disk = content;
      return content;
    };
    const onClose = vi.fn();
    const open = () => render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => disk} onSave={onSave} onClose={onClose} />);
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
    const conflictWith = async (theirs: string) => {
      disk = theirs;
      press('저장');
      fireEvent.click(await screen.findByRole('button', { name: words.conflictTakeFile }));
      await screen.findByDisplayValue(theirs);
    };
    const view = open();
    await screen.findByDisplayValue('initial');
    type('mine');
    await conflictWith('theirs');
    type('theirs, merged');
    await conflictWith('theirs again');

    // Both of their texts come round, whatever the file did meanwhile.
    press(words.conflictBackToMine);
    expect(screen.getByRole('textbox')).toHaveValue('theirs, merged');
    press(words.conflictKeepMine);
    await waitFor(() => expect(disk).toBe('theirs, merged'));
    expect(screen.getByTestId('editor-conflict')).toHaveTextContent(words.conflictFileShown);
    press(words.conflictBackToMine);
    expect(screen.getByRole('textbox')).toHaveValue('mine');

    // Closing discards what is on screen and nothing that was put aside.
    type('mine, and more');
    press(words.conflictKeepMine);
    await waitFor(() => expect(disk).toBe('mine, and more'));
    type('half a word');
    await conflictWith('theirs, last');
    type('typed over it');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(await screen.findByRole('button', { name: words.discardAction }));
    expect(onClose).toHaveBeenCalledOnce();
    view.unmount();
    open();
    await screen.findByDisplayValue('theirs, last');
    press(words.asideDiscard);
    expect(await screen.findByText(words.asideDiscardConfirm)).toBeVisible();
    expect(screen.getByTestId('docs-discard-text')).toHaveTextContent('half a word');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: words.asideDiscard }));
    await waitFor(() => expect(screen.queryByTestId('editor-conflict')).toBeNull());
  });

  // A save blocked by the identity guard is translated like a conflict.
  it('surfaces a localized message when the save is rejected by the uid identity guard', async () => {
    const guard = Object.assign(
      new Error('`uid:` is immutable. Rename or reclassify the node without changing its UID.'),
      { name: 'VaultIdentityUidError' },
    );
    const onSave = vi.fn().mockRejectedValue(guard);
    render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'initial'} onSave={onSave} onClose={vi.fn()} />,
    );
    const editor = await screen.findByDisplayValue('initial');
    fireEvent.change(editor, { target: { value: 'uid deleted' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    // The message renders after the rejected save settles, not in the same tick as the call.
    expect(
      await screen.findByText(
        '이 줄(uid)은 문서 이름이 바뀌어도 같은 문서임을 알아보게 하는 고유 번호라서 바꿀 수 없어요. uid 줄을 원래대로 되돌리거나, 그 줄만 지우고 저장하면 Atlas가 맞는 번호를 넣어요.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/is immutable/)).not.toBeInTheDocument();
  });

  it('asks before closing with unsaved changes', async () => {
    const onClose = vi.fn();
    const onSave = vi.fn();
    const view = render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE}
        doc={doc}
        getDocContent={async () => 'initial'}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    const editor = await screen.findByDisplayValue('initial');
    fireEvent.change(editor, { target: { value: 'unsaved' } });
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 's', metaKey: true });
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '계속 편집' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('unsaved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    fireEvent.click(screen.getByRole('button', { name: '변경 버리기' }));
    expect(onClose).toHaveBeenCalled();
    view.unmount();
    expect(window.localStorage.getItem(draftKey)).toBeNull();
  });

  it('stays open when Escape closes the folder switcher over it, and answers the next press', async () => {
    const onClose = vi.fn();
    const vault = {
      example: false, status: 'loaded', handle: { kind: 'directory', name: 'shop' }, manifest: { docs: [] }, recentVaults: [],
      open: vi.fn(), openRecent: vi.fn(), forgetRecent: vi.fn(),
    } as unknown as FixedVault;
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    render(
      <FixedLocalVault vault={vault}>
        <VaultSwitchChip />
        <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'initial'} onSave={vi.fn()} onClose={onClose} />
      </FixedLocalVault>,
    );
    await screen.findByDisplayValue('initial');
    const chip = screen.getByTestId('vault-switch-chip');
    fireEvent.click(chip);
    expect(chip).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  /*
   * Kept on purpose: the skeleton delay hides fast loads, and this test keeps slow loads announced.
   */
  it('announces a slow load through role=status', async () => {
    let resolve!: (v: string) => void;
    render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE}
        doc={doc}
        getDocContent={() => new Promise<string>((r) => (resolve = r))}
        onSave={saves()}
        onClose={vi.fn()}
      />,
    );
    // Nothing is announced before the window passes — there may be nothing to wait for.
    expect(screen.queryByRole('status')).toBeNull();
    const status = await screen.findByRole('status');
    expect(status).toHaveAttribute('aria-label', '파일 불러오는 중…');
    // Cleanup: resolve to clear the dangling promise.
    resolve('done');
    await screen.findByDisplayValue('done');
  });

  /**
   * Another vault's draft must not leak into this editor; with byte-identical files a save could
   * write A's draft over B's file.
   */
  it('does not read another vault\'s draft because the key includes the vault', async () => {
    window.localStorage.setItem(
      `ontology-atlas:docs-vault-editor-draft:other-vault:${doc.slug}`,
      JSON.stringify({
        slug: doc.slug,
        content: '# 남의 볼트에서 쓰던 글',
        diskContent: '# 남의 볼트에서 쓰던 글',
        updatedAt: Date.now(),
      }),
    );

    render(
      <DocsVaultEditor
        vaultScope={VAULT_SCOPE}
        doc={doc}
        getDocContent={() => Promise.resolve('# 이 볼트의 원본')}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const area = await screen.findByRole('textbox');
    await waitFor(() => expect((area as HTMLTextAreaElement).value).toContain('이 볼트의 원본'));
    expect((area as HTMLTextAreaElement).value).not.toContain('남의 볼트');
  });

  /**
   * Switching vaults with the editor open: `vaultScope` builds the draft key, so hooks missing it
   * write to or clear another vault's key.
   */
  it('moves a pending debounced draft to the new scope when the vault switches', async () => {
    const OTHER = 'other-vault';
    const otherKey = `ontology-atlas:docs-vault-editor-draft:${OTHER}:${doc.slug}`;

    const view = render(
      <DocsVaultEditor
        vaultScope={VAULT_SCOPE}
        doc={doc}
        getDocContent={() => Promise.resolve('# 원본')}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const area = (await screen.findByRole('textbox')) as HTMLTextAreaElement;
    await waitFor(() => expect(area.value).toContain('원본'));
    window.localStorage.clear();

    /*
     * Order matters: type first, then switch only the vault, so an armed debounce
     * without `vaultScope` in its deps writes to the old key. Typing after the switch would mask it.
     */
    fireEvent.change(area, { target: { value: '# 고친 것' } });

    view.rerender(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocsVaultEditor
          vaultScope={OTHER}
          doc={doc}
          getDocContent={() => Promise.resolve('# 원본')}
          onSave={vi.fn()}
          onClose={vi.fn()}
        />
      </IntlProvider>,
    );

    await waitFor(() => {
      const written = window.localStorage.getItem(otherKey);
      expect(
        written,
        'the draft must land under the new scope key',
      ).toBeTruthy();
      expect(JSON.parse(written as string).content).toContain('고친 것');
    });

    expect(
      window.localStorage.getItem(draftKey),
      'the draft must not remain under the old scope key',
    ).toBeNull();
  });
});

describe('DocsVaultEditor - the list a typed @ opens', () => {
  const target: VaultDoc = {
    ...doc,
    slug: 'capabilities/mcp-server',
    path: 'capabilities/mcp-server.md',
    title: 'MCP server',
    frontmatter: { kind: 'capability', title: 'MCP server', display_ko: '도구 서버' },
  };
  const editor = () => screen.getByLabelText('마크다운 편집기') as HTMLTextAreaElement;
  const listShown = () => screen.queryByText(/Esc 닫기/) !== null;

  async function typeMention(text: string) {
    render(
      <DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} allDocs={[doc, target]} getDocContent={async () => 'Body '} onSave={vi.fn()} onClose={vi.fn()} />,
    );
    await screen.findByDisplayValue('Body');
    const value = `Body ${text}`;
    fireEvent.change(editor(), { target: { value, selectionStart: value.length, selectionEnd: value.length } });
    fireEvent.keyUp(editor(), { key: text.at(-1) });
  }
  const press = (key: string) => {
    fireEvent.keyDown(editor(), { key });
    fireEvent.keyUp(editor(), { key });
  };

  it('stays closed after Escape is pressed and released, and while the same word is typed on', async () => {
    await typeMention('@mc');
    expect(listShown()).toBe(true);
    press('Escape');
    await waitFor(() => expect(listShown()).toBe(false));
    fireEvent.change(editor(), { target: { value: 'Body @mcp', selectionStart: 9, selectionEnd: 9 } });
    fireEvent.keyUp(editor(), { key: 'p' });
    expect(listShown()).toBe(false);
  });

  it('opens again for a new @ after one was dismissed', async () => {
    await typeMention('@mc');
    press('Escape');
    await waitFor(() => expect(listShown()).toBe(false));
    const next = 'Body @mc and @mc';
    fireEvent.change(editor(), { target: { value: next, selectionStart: next.length, selectionEnd: next.length } });
    expect(listShown()).toBe(true);
  });

  it('shows only the relations once Enter picked a document', async () => {
    await typeMention('@mc');
    press('Enter');
    await waitFor(() => expect(listShown()).toBe(false));
    expect(screen.getByText(koMessages.vaultWidgets.editor.mentionRelationLabel.split('{')[0].trim(), { exact: false })).toBeInTheDocument();
  });

  it('finds a document by the name it is listed under in the person\'s language', async () => {
    await typeMention('@도구');
    expect(screen.getByRole('button', { name: /도구 서버/ })).toBeInTheDocument();
  });
});

describe('DocsVaultEditor caret and draft line', () => {
  it('selects the wrapped word in the commit that bolds it', async () => {
    render(<DocsVaultEditor vaultScope={VAULT_SCOPE} doc={doc} getDocContent={async () => 'one word'} onSave={vi.fn()} onClose={vi.fn()} />);
    const area = await screen.findByDisplayValue('one word') as HTMLTextAreaElement;
    area.setSelectionRange(4, 8);
    area.blur();
    fireEvent.click(screen.getByRole('button', { name: koMessages.vaultWidgets.editor.tbBold.replace('{commandKey}', commandKey()) }));
    expect(area).toHaveValue('one **word**');
    expect(area).toHaveFocus();
    expect([area.selectionStart, area.selectionEnd]).toEqual([6, 10]);
  });
});
