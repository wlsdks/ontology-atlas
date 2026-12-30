import { renderHook } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useTypingShortcuts } from './use-typing-shortcut';

function press(init: KeyboardEventInit) {
  window.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
  );
}

/**
 * The regression this file exists for: with a Korean input source active the letter
 * keys emit Hangul jamo, so matching the *typed character* silently killed every
 * letter shortcut the app advertises -- for the exact audience the Korean shortcut
 * sheet is written for. Matching `event.code` (the position) is what a letter
 * shortcut actually means.
 */
describe('useTypingShortcuts', () => {
  it('fires a letter shortcut when a Korean input source rewrote the character', () => {
    const onFire = vi.fn();
    renderHook(() => useTypingShortcuts([{ combo: { key: 'd' }, onFire }]));

    press({ key: 'ㅇ', code: 'KeyD' });

    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('fires a meta letter shortcut under a Korean input source', () => {
    const onFire = vi.fn();
    renderHook(() => useTypingShortcuts([{ combo: { key: 'k', meta: true }, onFire }]));

    press({ key: 'ㅏ', code: 'KeyK', metaKey: true });

    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('fires once for a held key that asks for it, and keeps the repeats from everyone else', () => {
    const onFire = vi.fn();
    renderHook(() => useTypingShortcuts([{ combo: { key: 't', meta: true }, onFire, once: true }]));
    press({ key: 't', code: 'KeyT', metaKey: true });
    const repeat = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 't', code: 'KeyT', metaKey: true, repeat: true });
    window.dispatchEvent(repeat);
    expect(onFire).toHaveBeenCalledTimes(1);
    expect(repeat.defaultPrevented).toBe(true);
  });

  it('answers from a field held while it saves, and leaves one being typed in alone', () => {
    const onFire = vi.fn();
    renderHook(() => useTypingShortcuts([{ combo: { key: 'z', meta: true }, onFire }]));
    const field = document.body.appendChild(document.createElement('input'));
    const undo = () => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, bubbles: true }));

    undo();
    expect(onFire).not.toHaveBeenCalled();
    field.disabled = true;
    undo();
    expect(onFire).toHaveBeenCalledTimes(1);
    field.remove();
  });

  it('leaves the Shift form alone when the combo asks for Shift up', () => {
    const onFire = vi.fn();
    renderHook(() => useTypingShortcuts([{ combo: { key: 'z', meta: true, withoutShift: true }, onFire }]));

    press({ key: 'Z', code: 'KeyZ', metaKey: true, shiftKey: true });
    expect(onFire).not.toHaveBeenCalled();

    press({ key: 'z', code: 'KeyZ', metaKey: true });
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  describe('from a text field', () => {
    function pressIn(field: HTMLElement, wrapper?: HTMLElement) {
      const host = wrapper ?? document.body;
      host.appendChild(field);
      if (wrapper) document.body.appendChild(wrapper);
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', metaKey: true, bubbles: true, cancelable: true }));
      (wrapper ?? field).remove();
    }

    it('fires only a shortcut that asks for it', () => {
      const search = vi.fn();
      const other = vi.fn();
      renderHook(() =>
        useTypingShortcuts([
          { combo: { key: 'k' }, onFire: other },
          { combo: { key: 'k', meta: true }, inFields: true, onFire: search },
        ]),
      );
      pressIn(document.createElement('input'));
      pressIn(document.createElement('textarea'));
      expect(search).toHaveBeenCalledTimes(2);
      expect(other).not.toHaveBeenCalled();
    });

    it('fires while a syllable is still being composed in the field', () => {
      const onFire = vi.fn();
      const undo = vi.fn();
      renderHook(() =>
        useTypingShortcuts([
          { combo: { key: 'k', meta: true }, inFields: true, onFire },
          { combo: { key: 'z', meta: true }, onFire: undo },
        ]),
      );
      const field = document.body.appendChild(document.createElement('input'));
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㅏ', code: 'KeyK', metaKey: true, bubbles: true, isComposing: true }));
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, bubbles: true, isComposing: true }));
      field.remove();
      expect(onFire).toHaveBeenCalledTimes(1);
      expect(undo).not.toHaveBeenCalled();
    });

    it('leaves Control with a letter to the text of a field on a Mac', () => {
      vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
      const onFire = vi.fn();
      renderHook(() => useTypingShortcuts([{ combo: { key: 'k', meta: true }, inFields: true, onFire }]));
      const field = document.body.appendChild(document.createElement('textarea'));
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true }));
      expect(onFire).not.toHaveBeenCalled();
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', metaKey: true, bubbles: true }));
      expect(onFire).toHaveBeenCalledOnce();
      field.remove();
      vi.restoreAllMocks();
    });

    it('leaves the key to a field that used it, and to a field inside a modal', () => {
      const onFire = vi.fn();
      renderHook(() => useTypingShortcuts([{ combo: { key: 'k', meta: true }, inFields: true, onFire }]));
      const editor = document.createElement('textarea');
      editor.addEventListener('keydown', (event) => event.preventDefault());
      pressIn(editor);
      const modal = document.createElement('div');
      modal.setAttribute('aria-modal', 'true');
      pressIn(document.createElement('input'), modal);
      expect(onFire).not.toHaveBeenCalled();
    });
  });

  it('matches punctuation by character, not position', () => {
    const onFire = vi.fn();
    renderHook(() => useTypingShortcuts([{ combo: { key: '?' }, onFire }]));

    // Shift+/ produces `?` on both US and 2-set Korean layouts; the *position* is
    // what moves between layouts here, so the character stays the identity.
    press({ key: '?', code: 'Slash', shiftKey: true });

    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('leaves a letter alone while an open listbox owns the keyboard', () => {
    const onFire = vi.fn();
    renderHook(() => useTypingShortcuts([{ combo: { key: 'd' }, onFire }]));
    const listbox = document.createElement('div');
    listbox.setAttribute('role', 'listbox');
    const option = document.createElement('div');
    option.setAttribute('role', 'option');
    listbox.append(option);
    document.body.append(listbox);

    option.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'd', code: 'KeyD' }),
    );

    expect(onFire).not.toHaveBeenCalled();
    listbox.remove();
  });

  it('does not steal a keystroke that belongs to an IME composition', () => {
    const onFire = vi.fn();
    renderHook(() => useTypingShortcuts([{ combo: { key: 'd' }, onFire }]));

    press({ key: 'ㅇ', code: 'KeyD', isComposing: true });

    expect(onFire).not.toHaveBeenCalled();
  });

  it('keeps the meta requirement exact', () => {
    const onFire = vi.fn();
    renderHook(() => useTypingShortcuts([{ combo: { key: 'k', meta: true }, onFire }]));

    press({ key: 'ㅏ', code: 'KeyK' });

    expect(onFire).not.toHaveBeenCalled();
  });

  it('reads the current callback without reinstalling the listener', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(
      ({ onFire }: { onFire: () => void }) =>
        useTypingShortcuts([{ combo: { key: 'd' }, onFire }]),
      { initialProps: { onFire: first } },
    );

    rerender({ onFire: second });
    press({ key: 'd', code: 'KeyD' });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('answers from the frame that shows it on', () => {
    const onFire = vi.fn();
    const { rerender } = renderHook(
      ({ ready }: { ready: boolean }) => {
        useTypingShortcuts([{ combo: { key: '/' }, onFire, disabled: !ready }]);
        // Layout effects run once the new screen stands and before it is painted.
        useLayoutEffect(() => {
          if (ready) press({ key: '/', code: 'Slash' });
        }, [ready]);
      },
      { initialProps: { ready: false } },
    );

    rerender({ ready: true });

    expect(onFire).toHaveBeenCalledTimes(1);
  });
});
