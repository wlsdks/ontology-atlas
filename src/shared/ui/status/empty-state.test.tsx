import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EmptyState } from './empty-state';

/**
 * A page whose whole content is this card still needs a heading, so a screen reader can hear
 * why the surface did not open (`.claude/rules/surfaces.md`): `p` by default, `h1` when the
 * caller says the card is the page.
 */
describe("EmptyState title tag", () => {
  it("renders the title as p by default", () => {
    render(<EmptyState title="아직 없어요" />);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.getByText("아직 없어요").tagName).toBe("P");
  });

  it("renders a heading when titleAs is set", () => {
    render(<EmptyState titleAs="h1" title="공방은 넓은 화면에서 열려요" />);
    expect(
      screen.getByRole("heading", { level: 1, name: "공방은 넓은 화면에서 열려요" }),
    ).toBeInTheDocument();
  });
});
