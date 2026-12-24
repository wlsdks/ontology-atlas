import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChromeDivider, ChromeGroup, ChromeSegment } from './chrome-group';

describe('ChromeGroup', () => {
  it('is one tile-high chrome surface that holds its segments by the group inset', () => {
    render(
      <ChromeGroup aria-label="지도 명령" data-testid="group">
        <ChromeSegment>검색</ChromeSegment>
      </ChromeGroup>,
    );
    const group = screen.getByRole('group', { name: '지도 명령' });
    expect(group.className).toContain('h-[var(--chrome-tile-size)]');
    expect(group.className).toContain('px-[var(--chrome-group-inset)]');
    expect(group.className).toContain('bg-[color:var(--chrome-surface)]');
    expect(group.className).toContain('border-[color:var(--chrome-border)]');
    expect(group.className).toContain('shadow-[var(--chrome-shadow)]');
  });

  it('draws segments at the small control height with the inner radius, never their own border', () => {
    render(<ChromeSegment icon={<svg data-testid="icon" />}>보기</ChromeSegment>);
    const segment = screen.getByRole('button', { name: '보기' });
    expect(segment.className).toContain('h-[var(--control-h-sm)]');
    expect(segment.className).toContain('rounded-[var(--chrome-radius-inner)]');
    expect(segment.className).toContain('text-body');
    expect(segment.className).not.toMatch(/(^|\s)border(\s|$)/);
    expect(screen.getByTestId('icon')).toBeInTheDocument();
  });

  it('shows on or open with the active surface and its inset ring, and keeps focus on the segment', () => {
    render(<ChromeSegment active>최근 변경</ChromeSegment>);
    const segment = screen.getByRole('button', { name: '최근 변경' });
    expect(segment.className).toContain('bg-[color:var(--chrome-active-surface)]');
    expect(segment.className).toContain('shadow-[inset_0_0_0_1px_var(--chrome-active-border)]');
    expect(segment.className).toContain('focus-visible:ring-[color:var(--color-indigo-accent)]');
  });

  it('teaches the key it answers to with a cap that screen readers skip', () => {
    render(<ChromeSegment kbd="0">전체 맞추기</ChromeSegment>);
    const segment = screen.getByRole('button', { name: '전체 맞추기' });
    const cap = segment.querySelector('[data-chip-kbd]');
    expect(cap).toHaveTextContent('0');
    expect(cap).toHaveAttribute('aria-hidden', 'true');
  });

  it('names the folder and the agent in secondary ink and rests everything else at tertiary', () => {
    render(
      <>
        <ChromeSegment tone="secondary">에이전트</ChromeSegment>
        <ChromeSegment>알림</ChromeSegment>
      </>,
    );
    expect(screen.getByRole('button', { name: '에이전트' }).className).toContain('text-[color:var(--color-text-secondary)]');
    expect(screen.getByRole('button', { name: '알림' }).className).toContain('text-[color:var(--color-text-tertiary)]');
  });

  it('draws the search segment as a field inside the group', () => {
    render(<ChromeSegment field>검색</ChromeSegment>);
    expect(screen.getByRole('button', { name: '검색' }).className).toContain('bg-[color:var(--color-overlay-1)]');
  });

  it('dims a disabled segment the way every chrome control does', () => {
    render(<ChromeSegment disabled>최근 변경</ChromeSegment>);
    const segment = screen.getByRole('button', { name: '최근 변경' });
    expect(segment).toBeDisabled();
    expect(segment.className).toContain('disabled:opacity-55');
  });

  it('says there is something to do with primary ink on the top neutral ground, which hover keeps', () => {
    render(<ChromeSegment emphasis tone="secondary">풀 5</ChromeSegment>);
    const classes = screen.getByRole('button', { name: '풀 5' }).className.split(' ');
    expect(classes).toContain('bg-[color:var(--color-overlay-3)]');
    expect(classes).toContain('hover:bg-[color:var(--color-overlay-3)]');
    expect(classes).toContain('text-[color:var(--color-text-primary)]');
    expect(classes).not.toContain('text-[color:var(--color-text-secondary)]');
  });

  it('waits without a ground or a pointer answer, even with a count, and still takes the press', () => {
    const onClick = vi.fn();
    render(<ChromeSegment waiting emphasis onClick={onClick}>푸시 2</ChromeSegment>);
    const segment = screen.getByRole('button', { name: '푸시 2' });
    expect(segment).toHaveAttribute('aria-disabled', 'true');
    expect(segment).not.toBeDisabled();
    segment.focus();
    expect(segment).toHaveFocus();
    fireEvent.click(segment);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(segment.className).toContain('text-[color:var(--color-text-quaternary)]');
    expect(segment.className).toContain('focus-visible:ring-2');
    expect(segment.className).not.toMatch(/overlay-3|hover:|active:/);
  });

  it('leaves a caller that sets aria-disabled itself as it was', () => {
    render(<><ChromeSegment aria-disabled>여는 중</ChromeSegment><ChromeSegment>열기</ChromeSegment></>);
    const own = screen.getByRole('button', { name: '여는 중' });
    expect(own).toHaveAttribute('aria-disabled', 'true');
    expect(own.className).toBe(screen.getByRole('button', { name: '열기' }).className);
    expect(screen.getByRole('button', { name: '열기' })).not.toHaveAttribute('aria-disabled');
  });

  it('keeps the divider out of the accessibility tree', () => {
    const { container } = render(<ChromeDivider />);
    expect(container.querySelector('[data-chrome-divider]')).toHaveAttribute('aria-hidden', 'true');
  });

  it('forwards native button props', () => {
    const onClick = vi.fn();
    render(<ChromeSegment onClick={onClick} data-testid="fit" aria-pressed>맞추기</ChromeSegment>);
    fireEvent.click(screen.getByTestId('fit'));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('fit')).toHaveAttribute('aria-pressed', 'true');
  });
});
