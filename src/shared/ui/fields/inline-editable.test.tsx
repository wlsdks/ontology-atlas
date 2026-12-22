import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { endingLosesWords } from '@/shared/lib/navigation/unsaved-text';
import { InlineEditable } from './inline-editable';

describe('InlineEditable — readonly', () => {
  it('renders value without click handler when editable=false', () => {
    render(<InlineEditable value="고정 값" editable={false} onSave={() => {}} />);
    expect(screen.getByText('고정 값')).toBeInTheDocument();
  });

  it('readonly does not enter edit mode on click', () => {
    const onSave = vi.fn();
    const { container } = render(
      <InlineEditable value="x" editable={false} onSave={onSave} />,
    );
    const span = container.firstElementChild as HTMLElement;
    fireEvent.click(span);
    expect(container.querySelector('input')).toBeNull();
    expect(container.querySelector('textarea')).toBeNull();
  });

  it('readonly heading keeps its content as the accessible name; the field label is not a name', () => {
    render(
      <InlineEditable as="h1" value="Online Store" editable={false} onSave={() => {}} ariaLabel="프로젝트 이름" />,
    );
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveAccessibleName('Online Store');
    expect(heading).not.toHaveAttribute('aria-label');
    expect(heading).not.toHaveAttribute('aria-description');
  });

  it('editable view names the button by its content and describes it by the field', () => {
    render(
      <InlineEditable as="h1" value="Online Store" editable onSave={() => {}} ariaLabel="프로젝트 이름" />,
    );
    const button = screen.getByRole('button');
    expect(button).toHaveAccessibleName('Online Store');
    expect(button).toHaveAttribute('aria-description', '프로젝트 이름');
    expect(button).not.toHaveAttribute('aria-label');
  });

  // A button role on the `h1` would erase the heading; the press is a block inside it.
  it('an editable heading stays a heading of its level, with the press inside it', () => {
    render(
      <InlineEditable as="h1" value="Online Store" editable onSave={() => {}} ariaLabel="프로젝트 이름" />,
    );
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveAccessibleName('Online Store');
    expect(heading).not.toHaveAttribute('role');
    expect(heading).not.toHaveAttribute('tabindex');
    const button = within(heading).getByRole('button', { name: 'Online Store' });
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(screen.getByRole('textbox', { name: '프로젝트 이름' })).toHaveValue('Online Store');
  });

  it('a non-heading host is the button itself, as before', () => {
    render(<InlineEditable as="p" value="A description" editable onSave={() => {}} />);
    expect(screen.getByRole('button', { name: 'A description' }).tagName).toBe('P');
  });

  it('readonly empty value uses placeholder', () => {
    render(
      <InlineEditable value="" editable={false} onSave={() => {}} placeholder="클릭해서 추가" />,
    );
    expect(screen.getByText('클릭해서 추가')).toBeInTheDocument();
  });
});

describe('InlineEditable — editable', () => {
  it('clicking enters edit mode (single-line input)', () => {
    const { container } = render(
      <InlineEditable value="원본" editable onSave={() => {}} />,
    );
    fireEvent.click(container.firstElementChild as HTMLElement);
    expect(container.querySelector('input')).not.toBeNull();
  });

  it('multiline=true uses textarea instead of input', () => {
    const { container } = render(
      <InlineEditable value="원본" editable multiline onSave={() => {}} />,
    );
    fireEvent.click(container.firstElementChild as HTMLElement);
    expect(container.querySelector('textarea')).not.toBeNull();
    expect(container.querySelector('input')).toBeNull();
  });

  it('Enter commits new value via onSave', async () => {
    const onSave = vi.fn();
    const { container } = render(
      <InlineEditable value="원본" editable onSave={onSave} />,
    );
    fireEvent.click(container.firstElementChild as HTMLElement);
    const input = container.querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '바뀐 값' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('바뀐 값'));
  });

  it('Enter with same value skips onSave', async () => {
    const onSave = vi.fn();
    const { container } = render(
      <InlineEditable value="동일" editable onSave={onSave} />,
    );
    fireEvent.click(container.firstElementChild as HTMLElement);
    const input = container.querySelector('input') as HTMLInputElement;
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('Escape cancels without onSave', async () => {
    const onSave = vi.fn();
    const { container } = render(
      <InlineEditable value="원본" editable onSave={onSave} />,
    );
    fireEvent.click(container.firstElementChild as HTMLElement);
    const input = container.querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '취소될 값' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onSave).not.toHaveBeenCalled();
    expect(container.querySelector('input')).toBeNull();
  });

  it('saves what was typed when the screen goes away without a blur, and nothing after Escape', () => {
    const onSave = vi.fn();
    const open = (typed: string) => {
      const view = render(<InlineEditable value="원본" editable onSave={onSave} />);
      fireEvent.click(view.container.firstElementChild as HTMLElement);
      const input = view.container.querySelector('input') as HTMLInputElement;
      fireEvent.change(input, { target: { value: typed } });
      return { ...view, input };
    };
    open('반쯤 쓴 말').unmount();
    expect(onSave.mock.calls).toEqual([['반쯤 쓴 말']]);
    const cancelled = open('취소될 값');
    fireEvent.keyDown(cancelled.input, { key: 'Escape' });
    cancelled.unmount();
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('empty value with allowEmpty=false cancels (no onSave)', async () => {
    const onSave = vi.fn();
    const { container } = render(
      <InlineEditable value="원본" editable onSave={onSave} />,
    );
    fireEvent.click(container.firstElementChild as HTMLElement);
    const input = container.querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '   ' } }); // whitespace
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('empty value with allowEmpty=true commits empty string', async () => {
    const onSave = vi.fn();
    const { container } = render(
      <InlineEditable value="원본" editable allowEmpty onSave={onSave} />,
    );
    fireEvent.click(container.firstElementChild as HTMLElement);
    const input = container.querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(''));
  });
});

describe('InlineEditable: a paragraph', () => {
  const openParagraph = (onSave: (next: string) => void | Promise<void>) => {
    const { container } = render(<InlineEditable value="One. Two." view={<i>One.</i>} editable multiline onSave={onSave} />);
    expect(container).toHaveTextContent(/^One\.$/);
    fireEvent.click(container.firstElementChild as HTMLElement);
    return container.querySelector('textarea') as HTMLTextAreaElement;
  };

  it('opens on the whole value, not on what view mode draws, with the caret at its start', async () => {
    const field = openParagraph(() => {});
    expect(field.value).toBe('One. Two.');
    await waitFor(() => expect([field.selectionStart, field.selectionEnd]).toEqual([0, 0]));
  });

  it('Enter commits; Shift+Enter does not', async () => {
    const onSave = vi.fn();
    const field = openParagraph(onSave);
    fireEvent.change(field, { target: { value: 'One! Two.' } });
    fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('One! Two.'));
  });
});

it('keeps the typed words in the field when the save fails', async () => {
  const onSave = vi.fn().mockRejectedValue(new Error('conflict'));
  const { container } = render(<InlineEditable value="Before" editable onSave={onSave} />);
  fireEvent.click(container.firstElementChild as HTMLElement);
  const input = () => container.querySelector('input');
  fireEvent.change(input()!, { target: { value: 'After' } });
  await act(async () => fireEvent.keyDown(input()!, { key: 'Enter' }));
  expect(onSave).toHaveBeenCalledOnce();
  expect(input()).toHaveValue('After');
});

it('holds an edit nothing saved yet, so quitting asks, and lets it go when it is cancelled', () => {
  render(<InlineEditable value="Online Store" editable onSave={() => {}} ariaLabel="Name" />);
  fireEvent.click(screen.getByRole('button'));
  expect(endingLosesWords()).toBe(false);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Online Store and' } });
  expect(endingLosesWords()).toBe(true);
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  expect(endingLosesWords()).toBe(false);
});

describe('InlineEditable — the value changes from outside while the field is open', () => {
  it('writes nothing back when nothing was typed', () => {
    const onSave = vi.fn();
    const { rerender } = render(<InlineEditable value="old" editable onSave={onSave} dataTestId="field" />);
    fireEvent.click(screen.getByTestId('field'));
    rerender(<InlineEditable value="from outside" editable onSave={onSave} dataTestId="field" />);
    expect(screen.getByTestId('field')).toHaveValue('from outside');
    fireEvent.blur(screen.getByTestId('field'));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId('field')).toHaveTextContent('from outside');
  });

  it('writes nothing back when what was typed was undone', () => {
    const onSave = vi.fn();
    const { rerender } = render(<InlineEditable value="old" editable onSave={onSave} dataTestId="field" />);
    fireEvent.click(screen.getByTestId('field'));
    fireEvent.change(screen.getByTestId('field'), { target: { value: 'oldx' } });
    fireEvent.change(screen.getByTestId('field'), { target: { value: 'old' } });
    rerender(<InlineEditable value="from outside" editable onSave={onSave} dataTestId="field" />);
    expect(screen.getByTestId('field')).toHaveValue('from outside');
    fireEvent.blur(screen.getByTestId('field'));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('writes nothing back when the typing is undone after the change', () => {
    const onSave = vi.fn();
    const { rerender } = render(<InlineEditable value="old" editable onSave={onSave} dataTestId="field" />);
    fireEvent.click(screen.getByTestId('field'));
    fireEvent.change(screen.getByTestId('field'), { target: { value: 'oldx' } });
    rerender(<InlineEditable value="from outside" editable onSave={onSave} dataTestId="field" />);
    fireEvent.change(screen.getByTestId('field'), { target: { value: 'old' } });
    expect(screen.getByTestId('field')).toHaveValue('old');
    fireEvent.blur(screen.getByTestId('field'));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId('field')).toHaveTextContent('from outside');
  });
});
