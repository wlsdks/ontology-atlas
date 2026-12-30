import type { PageState } from '@/shared/contract/web-pages';
import type { PagePlace, PageStep } from '@/shared/contract/web-tab';

/** Why an address was not opened: it is none, or no page could be made for it. */
export type NotOpened = 'not-an-address' | 'not-opened';

/** The page of a tab as Rust holds it, by its number. */
export interface WebTabLink {
  /** Opens what was typed. A page's number, `null` where the person's own browser took it, or why not. */
  open(address: string, place: PagePlace): Promise<number | null | NotOpened>;
  /** What each page says of itself, by its number: all that stand now, again whenever one says something. */
  listen(hears: (pages: ReadonlyMap<number, PageState>) => void): void;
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
