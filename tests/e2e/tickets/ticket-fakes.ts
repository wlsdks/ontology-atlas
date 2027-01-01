import type { TaskAsk, TaskAsksItem } from "../../../src/shared/contract/task-asks";
import type { AskedLine, LinkedTicket, NotSettledLine, OpenedTicket, RowRead, ScopeLine, Settled, TicketOpenOutput, TicketPlace, TicketRow, TicketWriteInput, TicketsListOutput, TicketsOutsideScopeOutput, TicketsRuleOutput, WorkWithoutTicketOutput } from "../../../src/shared/contract/tickets";
import type { AgentSessionsRead, StepTrailRead } from "../../../src/shared/contract/work-status";
import type { PageFakes } from "../fake-operations";
import { answerOfLine } from "./outside-answers";
import { answerOverTime, type PlantedOverTime } from "./over-time-answers";

/** What a repository's tickets answer: plain data, so that it can also be read from a file. */
export interface PlantedTickets {
  list: TicketsListOutput;
  opened: Record<string, TicketOpenOutput>;
  without: WorkWithoutTicketOutput;
  rule: TicketsRuleOutput;
  asks: TaskAsk[];
  /** Where merged work left its scope. */
  outside: TicketsOutsideScopeOutput;
  /** Which ticket changed the code of which, and what the list does not have. */
  overTime?: PlantedOverTime;
  /** Why no ticket can be written now. */
  refusesWrite?: "ticket-not-saved" | "ticket-not-there" | "ticket-has-one" | "ticket-not-nameable" | "ticket-needs-map";
  /** The numbers of the tickets about a concept by its slug, where more than those that name it: only Rust knows its code. */
  about?: Record<string, string[]>;
  /** The finished tickets `list` only counts. */
  older?: RowRead[];
  /** What runs in the repository, and what it did in the last quarter of an hour. */
  sessions: AgentSessionsRead;
  steps: StepTrailRead;
}

/**
 * Leaves nothing counted that the app could not count over `files`, a folder's Markdown by path: what lies outside
 * of a scope that names no place, or one the map does not have, and what changed in such a place.
 */
export function countedOver(planted: PlantedTickets, files: Readonly<Record<string, string>>): PlantedTickets {
  const isKnown = (place: TicketPlace) => place.kind === "path" || `${place.concept}.md` in files;
  const isCounted = ({ places }: TicketRow) => places.length > 0 && places.every(isKnown);
  if (planted.list.kind === "read") for (const read of planted.list.rows) if (read.kind === "ticket" && !isCounted(read.row)) read.row.outside = null;
  for (const read of Object.values(planted.opened)) {
    if (read.kind !== "open") continue;
    const { row, changes, mustNot } = read.ticket;
    if (!isCounted(row)) {
      row.outside = null;
      if (changes.kind === "read") changes.outside = null;
    }
    for (const each of mustNot) if (each.kind === "place" && !isKnown(each.place)) each.changed = null;
  }
  return planted;
}

const MOST_LINKED = 40;

/** What `ticket_links` answers over `opened`: the lines one ticket left and another took up, both ways. */
function linksOver(opened: PlantedTickets["opened"], number: string): { tickets: LinkedTicket[]; notLinked: string[]; goesOn: boolean } {
  const readOf = (of: string): RowRead | null => {
    const read = opened[of];
    if (read?.kind === "open") return { kind: "ticket", row: read.ticket.row };
    return read?.kind === "damaged" || read?.kind === "newer" ? { kind: read.kind, number: of } : null;
  };
  const met = new Map<string, LinkedTicket>([[number, { number, read: readOf(number), left: [], tookUp: [] }]]);
  const waiting: { of: string; way: "back" | "on" | "both" }[] = [{ of: number, way: "both" }];
  let goesOn = false;
  const meet = (of: string, way: "back" | "on") => {
    const known = met.get(of);
    if (known) return known;
    if (met.size > MOST_LINKED) {
      goesOn = true;
      return null;
    }
    const linked: LinkedTicket = { number: of, read: readOf(of), left: [], tookUp: [] };
    met.set(of, linked);
    waiting.push({ of, way });
    return linked;
  };
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const { of, way } = next;
    const read = opened[of];
    if (read?.kind !== "open") continue;
    if (way !== "on") for (const { ticket, text } of read.ticket.from) { const before = meet(ticket, "back"); if (text !== null) before?.left.push(text); }
    if (way !== "back") for (const { settled, text } of read.ticket.left) if (settled?.kind === "by-ticket") meet(settled.ticket, "on")?.tookUp.push({ from: of, text });
  }
  return { tickets: [...met.values()].sort((one, other) => Number(one.number.slice(2)) - Number(other.number.slice(2))), notLinked: [], goesOn };
}

const numberOf = (read: RowRead) => (read.kind === "ticket" ? read.row.number : read.number);

/**
 * The tickets operations, answered from `planted` and kept as the app keeps them: a ticket that is written
 * stands in the next list, a line that is settled leaves the open ones, and an answered question goes.
 */
export function ticketFakes(planted: PlantedTickets): { fakes: PageFakes; planted: PlantedTickets; changed: () => void } {
  let changes = 0;
  const removed: RowRead[] = [];
  const changed = () => {
    changes += 1;
  };
  let tellAsks: ((item: TaskAsksItem) => void) | null = null;
  const openOf = (number: string): OpenedTicket | null => {
    const read = planted.opened[number];
    return read?.kind === "open" ? read.ticket : null;
  };
  const settle = (lines: AskedLine[], settled: Settled | null): NotSettledLine[] => {
    changed();
    return lines.flatMap(({ ticket, line }): NotSettledLine[] => {
      const left = openOf(ticket)?.left.find((each) => each.line === line);
      if (!left) return [];
      left.settled = settled;
      return [];
    });
  };
  const now = () => new Date().toISOString();
  let pressed: () => unknown = () => null;
  const offer = <Input>(run: (input: Input) => unknown) => (input: Input) => {
    pressed = () => run(input);
    return { shown: null };
  };
  // Each press answers what its own offer prepared; the types of the ends are those of the acts.
  const press = () => [{ kind: "done", did: pressed() }] as never;

  const offerWrite = offer(({ asked, from, line }: TicketWriteInput) => {
    if (planted.list.kind !== "read") return { number: "T-1", notSettled: [] };
    const newest = Math.max(0, ...planted.list.rows.map((read) => Number(numberOf(read).slice(2))));
    const number = `T-${newest + 1}`;
    const at = now();
    const row: OpenedTicket["row"] = {
      number, title: asked.split("\n", 1)[0]!, state: "not-taken", agentNow: "not-known", report: { kind: "not-given" }, agent: null, task: null, branch: null,
      writtenAt: at, beganAt: null, lastWordAt: at, waitingSinceAt: null, landedAt: null, places: [], outside: null, sharesWith: [],
    };
    planted.list.rows.unshift({ kind: "ticket", row });
    planted.opened[number] = {
      kind: "open",
      ticket: {
        row, writtenBy: "person", asked, askedIs: "their-words", folder: null, sessionPlace: null, wentOn: [], mayChange: [], widened: [], mustNot: [], doneWhen: [], found: [], did: [], decided: [], left: [], settles: line ? { from: line.from, to: line.to, seenIn: [{ number: "T-20", isThere: true }, { number: "T-3", isThere: false }] } : null, isLineAwaited: false,
        from: from.map((of) => ({ ...of, text: openOf(of.ticket)?.left.find(({ line }) => line === of.line)?.text ?? null })),
        commits: { base: null, newest: null, newestAt: null, landed: null, made: [] }, changes: { kind: "not-taken" }, map: "read", markdown: asked, path: `/tickets/${number}.md`,
      },
    };
    if (line && planted.outside.kind === "told" && planted.outside.standing.kind === "lines") {
      const { standing } = planted.outside;
      const settled = (each: ScopeLine): ScopeLine => (JSON.stringify([each.from, each.to]) === JSON.stringify([line.from, line.to]) ? { ...each, work: { kind: "on-it", row } } : each);
      planted.outside.standing = { ...standing, lines: standing.lines.map(settled), weaker: standing.weaker.map(settled) };
    }
    return { number, notSettled: settle(from, { kind: "by-ticket", settledAt: at, ticket: number }) };
  });

  const fakes: PageFakes = {
    work_status_agent_sessions: () => planted.sessions,
    work_status_step_trail: () => planted.steps,
    tickets_list: () => ({ ...planted.list, ...(planted.list.kind === "read" ? { stamp: `stamp ${changes}` } : {}) }),
    tickets_stamp: () => ({ stamp: planted.list.kind === "read" ? `stamp ${changes}` : null }),
    ticket_open: ({ number }) => planted.opened[number] ?? { kind: "gone" },
    ticket_links: ({ number }) => ({ kind: "read", ...linksOver(planted.opened, number) }),
    tickets_search: ({ text, part, among, skip }) => {
      if (planted.list.kind !== "read") return planted.list;
      if (among === "older") {
        const older = planted.older ?? [];
        return { kind: "read", rows: older.slice(skip, skip + 50), hasMore: older.length > skip + 50, isStillReading: false };
      }
      const isAbout = (read: RowRead) => {
        if (!part) return true;
        const about = part.kind === "concept" ? planted.about?.[part.slug] : undefined;
        if (about) return about.includes(numberOf(read));
        return read.kind === "ticket" && read.row.places.some((place) => (part.kind === "concept" ? place.kind === "concept" && place.concept === part.slug : place.kind === "path" && place.path.startsWith(part.path)));
      };
      const words = text.toLowerCase().split(/\s+/).filter(Boolean);
      const rows = planted.list.rows.filter((read) => isAbout(read) && words.every((word) => JSON.stringify(read).toLowerCase().includes(word)));
      return { kind: "read", rows, hasMore: false, isStillReading: false };
    },
    tickets_outside_scope: () => planted.outside,
    tickets_over_time: (input) => answerOverTime(planted, Date.now(), input),
    tickets_of_line: (input) => answerOfLine(Date.now(), planted.outside, input),
    work_without_ticket: () => planted.without,
    ticket_file_show: () => null,
    tickets_rule: () => planted.rule,
    tickets_rule_add: {
      offer: offer(() => {
        if (planted.rule.kind === "read") planted.rule = { ...planted.rule, files: [], havingIt: [...planted.rule.havingIt, ...planted.rule.files], linesThere: planted.rule.text };
        changed();
        return null;
      }),
      press,
    },
    ticket_write: {
      offer: (input) => (planted.refusesWrite ? { refused: { code: planted.refusesWrite, class: "changed", retry: { kind: "ask" } } } : offerWrite(input)),
      press,
    },
    ticket_settle: {
      offer: offer(({ lines, how }) => ({ notSettled: settle(lines, how === "undo" ? null : { kind: "not-needed", settledAt: now() }) })),
      press,
    },
    ticket_remove: {
      offer: offer(({ number, how }) => {
        if (planted.list.kind !== "read") return null;
        const { rows } = planted.list;
        if (how === "remove") removed.push(...rows.splice(rows.findIndex((read) => numberOf(read) === number), 1));
        else rows.push(...removed.splice(removed.findIndex((read) => numberOf(read) === number), 1));
        changed();
        return null;
      }),
      press,
    },
    task_asks: {
      open: (_, tell) => {
        tellAsks = tell.item;
        tell.snapshot({ asks: planted.asks, standings: [] });
      },
    },
    task_ask_answer: {
      offer: offer(({ ask }) => {
        planted.asks = planted.asks.filter(({ id }) => id !== ask);
        tellAsks?.({ kind: "went", id: ask });
        return null;
      }),
      press,
    },
  };
  return { fakes, planted, changed };
}
