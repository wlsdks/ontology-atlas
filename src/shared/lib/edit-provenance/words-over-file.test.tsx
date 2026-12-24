import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';

import { useWordsOverFile } from './words-over-file';

const formOver = (name: string, description: string) =>
  renderHook(({ file, isSaving }) => useWordsOverFile(file, isSaving), {
    initialProps: { file: { name, description }, isSaving: false },
  });

it('shows the new text in a field nobody typed in, and asks about the one somebody did', () => {
  const form = formOver('Payment', 'Takes money.');
  act(() => form.result.current.set({ description: 'Takes the money.' }));
  form.rerender({ file: { name: 'Payments', description: 'Takes money, once.' }, isSaving: false });
  expect(form.result.current.values).toEqual({ name: 'Payments', description: 'Takes the money.' });
  expect(form.result.current.clashes).toEqual(['description']);
});

it('keeps both texts: the file text is shown while the words wait, and they come back to be saved', () => {
  const form = formOver('Payment', 'Takes money.');
  act(() => form.result.current.set({ description: 'Mine.' }));
  form.rerender({ file: { name: 'Payment', description: 'Theirs.' }, isSaving: false });
  act(() => form.result.current.showFile());
  expect(form.result.current).toMatchObject({ values: { description: 'Theirs.' }, isAside: true, isDirty: true, clashes: [] });
  act(() => form.result.current.backToMine());
  expect(form.result.current).toMatchObject({ values: { description: 'Mine.' }, isAside: false, isDirty: true, clashes: [] });
  form.rerender({ file: { name: 'Payment', description: 'Theirs again.' }, isSaving: false });
  expect(form.result.current.clashes).toEqual(['description']);
});

it('says nothing about its own words landing, or about the writer spelling them its own way', () => {
  const form = formOver('Payment', 'Takes money.');
  act(() => form.result.current.set({ description: 'Mine. ' }));
  form.rerender({ file: { name: 'Payment', description: 'Mine.' }, isSaving: true });
  expect(form.result.current.clashes).toEqual([]);
  act(() => form.result.current.saved(form.result.current.values));
  form.rerender({ file: { name: 'Payment', description: 'Mine.' }, isSaving: false });
  expect(form.result.current).toMatchObject({ values: { description: 'Mine.' }, isDirty: false, clashes: [] });
});

it('keeps what was typed while a save was on its way, and still calls it unsaved', () => {
  const form = formOver('Payment', 'Takes money.');
  act(() => form.result.current.set({ description: 'Mine.' }));
  const written = form.result.current.values;
  form.rerender({ file: { name: 'Payment', description: 'Takes money.' }, isSaving: true });
  act(() => form.result.current.set({ description: 'Mine. And more.' }));
  act(() => form.result.current.saved(written));
  form.rerender({ file: { name: 'Payment', description: 'Mine.' }, isSaving: false });
  expect(form.result.current).toMatchObject({ values: { description: 'Mine. And more.' }, isDirty: true, clashes: [] });
});
