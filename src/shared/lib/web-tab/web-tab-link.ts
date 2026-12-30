import type { PagePlace, PageState, PageStep } from '@/shared/contract/web-tab';

/** Why an address was not opened: it is none, or no page could be made for it. */
export type NotOpened = 'not-an-address' | 'not-opened';

/** The page of a tab as Rust holds it, by its number. */
export interface WebTabLink {
  /** Opens what was typed. A page's number, `null` where the person's own browser took it, or why not. */
  open(address: string, place: PagePlace, onChange: (state: PageState) => void): Promise<number | null | NotOpened>;
  go(page: number, address: string): Promise<NotOpened | null>;
  step(page: number, step: PageStep): void;
  /** `null` hides it. */
  place(page: number, place: PagePlace | null): void;
  focus(page: number): void;
  /** What it shows now; `null` where WebKit drew nothing. */
  picture(page: number): Promise<Blob | null>;
  close(page: number): void;
  openInOwnBrowser(address: string): void;
}
