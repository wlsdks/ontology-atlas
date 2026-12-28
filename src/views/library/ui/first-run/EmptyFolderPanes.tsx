import { useId, type ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { useFoldedList } from "@/shared/lib/navigation/use-folded-list";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";
import { PageListButton, type PageListName } from "@/shared/ui/layout/page-list-button";

/** On the row of the list that brings its text, where a narrow page shows one of the two. */
export const PANE_ROWS = "[data-row]";

/**
 * A list and the sheet beside it, for a folder without a source: what to go by at the left, the one
 * act and the text at the right. A page too narrow for both shows the sheet, and the list on a press.
 */
export function EmptyFolderPanes({ title, body, list, listName, count, head, textName, children, scrollKey, listScrollKey, scroller }: {
  title: string;
  body: string;
  list: ReactNode;
  listName: PageListName;
  count: number | string;
  head: ReactNode;
  /** Names the text for a screen reader, as its head does for the eye. */
  textName: string;
  children: ReactNode;
  /** The text's own place, kept while the app runs; the list has one of its own. */
  scrollKey: string | null;
  listScrollKey: string;
  scroller?: (node: HTMLDivElement | null) => void;
}) {
  const folded = useFoldedList(true, PANE_ROWS);
  const listId = useId();
  const listScroll = useKeptScroll<HTMLElement>(listScrollKey);
  const textScroll = useKeptScroll<HTMLDivElement>(scrollKey, scroller);
  return (
    <div data-testid="library-start-stage" className="@container/page flex min-h-0 min-w-0 flex-1">
      <div className="grid min-h-0 min-w-0 flex-1 grid-cols-[18.25rem_minmax(0,1fr)] grid-rows-[3.25rem_minmax(0,1fr)] @max-fold/page:grid-cols-[auto_minmax(0,1fr)]">
        <div className="col-start-1 row-start-1 flex items-center border-b border-[color:var(--color-divider)] pl-3 @fold/page:hidden">
          <PageListButton list={folded} controls={listId} name={listName} count={count} />
        </div>
        <section
          id={listId}
          ref={listScroll}
          aria-label={title}
          onClickCapture={folded.onClickCapture}
          className={cn(
            "atlas-scroll-quiet col-start-1 row-span-2 row-start-1 min-h-0 overflow-y-auto border-r border-[color:var(--color-divider)] px-2 pb-[var(--page-bottom-breath)]",
            "@max-fold/page:col-span-2 @max-fold/page:row-span-1 @max-fold/page:row-start-2 @max-fold/page:border-r-0",
            !folded.isShown && "@max-fold/page:hidden",
          )}
        >
          <header className="px-3 pt-3 pb-5">
            <h2 className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</h2>
            <p className="break-keep text-body text-[color:var(--color-text-tertiary)]">{body}</p>
          </header>
          {list}
        </section>
        <header className="col-start-2 row-start-1 flex min-w-0 items-center gap-2.5 border-b border-[color:var(--color-divider)] pr-5 pl-6 @max-fold/page:pl-3">
          {head}
        </header>
        <div
          ref={textScroll}
          /* A text without a press in it is scrolled by the keyboard from here. */
          tabIndex={0}
          role="region"
          aria-label={textName}
          data-testid="library-start-text"
          className={cn(
            "atlas-scroll-quiet col-start-2 row-start-2 min-h-0 overflow-y-auto px-12 pt-9 pb-[var(--page-bottom-breath)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
            "@max-fold/page:col-span-2 @max-fold/page:col-start-1 @max-fold/page:px-10",
            folded.isShown && "@max-fold/page:hidden",
          )}
        >
          <div className="mx-auto w-full max-w-[42.5rem]">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** A group of the list: its name, how many it holds, and what can be done to all of them. */
export function ListGroup({ id, count, action, children }: { id: string; count: number | string; action?: ReactNode; children: string }) {
  return (
    <div className="flex h-9 items-center gap-2 px-3">
      <h3 id={id} className="min-w-0 truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{children}</h3>
      <span className="rounded-full bg-[color:var(--color-overlay-2)] px-2 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>
      {action ? <span className="ml-auto flex shrink-0">{action}</span> : null}
    </div>
  );
}

/** A row that opens its text beside the list; `isOpen` is the one shown there. */
export function rowClass(isOpen: boolean): string {
  return cn(
    "flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-card px-3 text-left transition-colors",
    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
    isOpen ? "bg-[color:var(--color-overlay-3)]" : "hover:bg-[color:var(--color-overlay-1)]",
  );
}
