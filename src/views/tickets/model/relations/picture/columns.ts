import { mostAtOnce, ranAtOnce, type Join, type PictureTicket, type TimeSpan } from './picture-ticket';

/** What it costs a line to lead past other tickets, from beside each other to through a column without a gap. */
const BESIDE = 1;
const UNDER_OTHERS = 1.6;
const ACROSS_A_COLUMN = 3;
const NO_GAP = 80;
const LEFT_PULL_JOINED = 0.02;
const LEFT_PULL_ALONE = 0.06;
const MOST_ROUNDS = 8;
const LEAST_GAIN = 1e-6;

/** So much is tried in all: many arrangements of a few tickets, one of a great many. The same tickets always get the same number. */
const MOST_WORK = 120_000;
const MOST_STARTS = 40;

interface Pair {
  later: number;
  earlier: number;
}

/** The same numbers every time, so that the same tickets give the same picture. */
function repeatableRandom(): () => number {
  let seed = 11;
  return () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
}

/** Tickets in `count` columns, each column by when they began. */
function createColumns(spans: readonly TimeSpan[], count: number) {
  const columnOf = spans.map(() => -1);
  let rows: number[][] = Array.from({ length: count }, () => []);

  const put = (ticket: number, column: number) => {
    columnOf[ticket] = column;
    const row = rows[column]!;
    let at = row.length;
    while (at > 0 && spans[row[at - 1]!]!.beganMs > spans[ticket]!.beganMs) at -= 1;
    row.splice(at, 0, ticket);
  };

  const hasGap = (column: number, fromMs: number, toMs: number): boolean => {
    let freeFromMs = fromMs;
    for (const ticket of rows[column]!) {
      const { beganMs, endedMs } = spans[ticket]!;
      if (endedMs <= freeFromMs) continue;
      if (beganMs > freeFromMs) return true;
      freeFromMs = endedMs;
      if (freeFromMs >= toMs) return false;
    }
    return freeFromMs < toMs;
  };

  return {
    columnOf,
    put,
    clear() {
      columnOf.fill(-1);
      rows = rows.map(() => []);
    },
    isFreeAfterLast(column: number, beganMs: number): boolean {
      const last = rows[column]!.at(-1);
      return last === undefined || spans[last]!.endedMs <= beganMs;
    },
    /** `ticket` and all that have to change places with it, so that no two that ran at once share a column. */
    chain(ticket: number, column: number): number[] {
      const own = columnOf[ticket]!;
      const chained = new Set([ticket]);
      for (const next of chained) {
        for (const other of rows[columnOf[next] === own ? column : own]!) if (!chained.has(other) && ranAtOnce(spans[other]!, spans[next]!)) chained.add(other);
      }
      return [...chained];
    },
    exchange(tickets: readonly number[], one: number, other: number) {
      const goingTo = tickets.map((ticket) => (columnOf[ticket] === one ? other : one));
      const going = new Set(tickets);
      for (const column of [one, other]) rows[column] = rows[column]!.filter((ticket) => !going.has(ticket));
      tickets.forEach((ticket, at) => put(ticket, goingTo[at]!));
    },
    ticketsIn: (one: number, other: number): number[] => [...rows[one]!, ...rows[other]!],
    exchangeWhole(one: number, other: number) {
      [rows[one], rows[other]] = [rows[other]!, rows[one]!];
      for (const column of [one, other]) for (const ticket of rows[column]!) columnOf[ticket] = column;
    },
    costOf({ later, earlier }: Pair): number {
      const [from, to] = [columnOf[later]!, columnOf[earlier]!];
      const [laterSpan, earlierSpan] = [spans[later]!, spans[earlier]!];
      if (from === to) return rows[to]!.some((other) => other !== later && other !== earlier && spans[other]!.beganMs >= earlierSpan.endedMs && spans[other]!.endedMs <= laterSpan.beganMs) ? UNDER_OTHERS : 0;
      let cost = BESIDE;
      const step = to > from ? 1 : -1;
      for (let column = from + step; column !== to; column += step) cost += hasGap(column, earlierSpan.beganMs, laterSpan.endedMs) ? ACROSS_A_COLUMN : NO_GAP;
      return cost;
    },
  };
}

/**
 * The column of each ticket: two that ran at once never share one, there are no more than ran at once, and joined ones
 * stand under or beside each other. The first arrangement alone is enough to tell how far apart two stand in time.
 * O(starts · rounds · n · columns · joins).
 */
export function columnsOf(tickets: readonly PictureTicket[], joins: readonly Join[], search: 'whole' | 'first-only' = 'whole'): { count: number; columnOf: ReadonlyMap<PictureTicket, number> } {
  const count = mostAtOnce(tickets);
  const ordered = tickets.toSorted((one, other) => one.beganMs - other.beganMs || one.number.localeCompare(other.number, 'en', { numeric: true }));
  const indexOf = new Map(ordered.map((ticket, index) => [ticket, index]));
  const pairs = joins.map(({ later, earlier }) => ({ later: indexOf.get(later)!, earlier: indexOf.get(earlier)! }));
  const pairsOf = new Map<number, Pair[]>();
  for (const pair of pairs) for (const end of [pair.later, pair.earlier]) pairsOf.set(end, [...(pairsOf.get(end) ?? []), pair]);
  const columns = createColumns(ordered, count);
  const { columnOf } = columns;
  const pullLeft = (ticket: number) => columnOf[ticket]! * (pairsOf.has(ticket) ? LEFT_PULL_JOINED : LEFT_PULL_ALONE);
  const random = repeatableRandom();
  const arrange = (isFirst: boolean) => {
    columns.clear();
    ordered.forEach(({ beganMs }, ticket) => {
      let best = { column: -1, cost: Infinity };
      for (let column = 0; column < count; column += 1) {
        if (!columns.isFreeAfterLast(column, beganMs)) continue;
        let cost = column * LEFT_PULL_ALONE + (isFirst ? 0 : random() * 1.5);
        for (const { later, earlier } of pairsOf.get(ticket) ?? []) {
          const other = columnOf[later === ticket ? earlier : later]!;
          if (other >= 0) cost += Math.abs(other - column);
        }
        if (cost < best.cost) best = { column, cost };
      }
      columns.put(ticket, best.column);
    });
  };
  const improve = () => {
    const costs = pairs.map(columns.costOf);
    let cost = costs.reduce((sum, each) => sum + each, 0) + ordered.reduce((sum, _, ticket) => sum + pullLeft(ticket), 0);
    /** Counts again only what stands in the two columns or leads over them. */
    const keepsIfCheaper = (one: number, other: number, tickets: readonly number[], change: () => void): boolean => {
      const [least, most] = [Math.min(one, other), Math.max(one, other)];
      const leadsThere = ({ later, earlier }: Pair) => {
        const [from, to] = [columnOf[later]!, columnOf[earlier]!];
        return (from > to ? from : to) >= least && (from < to ? from : to) <= most;
      };
      // Two that stand on the same side of both columns do so afterwards too.
      const touched: number[] = [];
      for (let at = 0; at < pairs.length; at += 1) if (leadsThere(pairs[at]!)) touched.push(at);
      let gained = 0;
      for (const ticket of tickets) gained += pullLeft(ticket);
      change();
      for (const ticket of tickets) gained -= pullLeft(ticket);
      const changed = touched.map((at) => columns.costOf(pairs[at]!));
      touched.forEach((at, index) => {
        gained += costs[at]! - changed[index]!;
      });
      if (gained <= LEAST_GAIN) {
        change();
        return false;
      }
      touched.forEach((at, index) => {
        costs[at] = changed[index]!;
      });
      cost -= gained;
      return true;
    };
    for (let round = 0; round < MOST_ROUNDS; round += 1) {
      let isBetter = false;
      for (const ticket of pairsOf.keys()) {
        for (let column = 0; column < count; column += 1) {
          const own = columnOf[ticket]!;
          if (column === own) continue;
          const chained = columns.chain(ticket, column);
          if (keepsIfCheaper(own, column, chained, () => columns.exchange(chained, own, column))) isBetter = true;
        }
      }
      for (let one = 0; one < count; one += 1) {
        for (let other = one + 1; other < count; other += 1) {
          if (keepsIfCheaper(one, other, columns.ticketsIn(one, other), () => columns.exchangeWhole(one, other))) isBetter = true;
        }
      }
      if (!isBetter) break;
    }
    return cost;
  };
  let best: { cost: number; columnOf: number[] } | null = null;
  const starts = pairs.length === 0 || search === 'first-only' ? 1 : Math.max(1, Math.min(MOST_STARTS, Math.round(MOST_WORK / (pairsOf.size * count * pairs.length))));
  for (let start = 0; start < starts; start += 1) {
    arrange(start === 0);
    const cost = search === 'whole' ? improve() : 0;
    if (best === null || cost < best.cost - LEAST_GAIN) best = { cost, columnOf: [...columnOf] };
  }
  return { count, columnOf: new Map(ordered.map((ticket, index) => [ticket, best?.columnOf[index] ?? 0])) };
}

/**
 * Columns for older tickets, all of which ended before the placed ones did, beside which nothing placed moves: each
 * goes to the free column nearest to what it is joined to. One finds none free only where more than `count` ran at
 * once, and then there is one column more. O(n · columns · joins).
 */
export function columnsBelow(placed: ReadonlyMap<PictureTicket, number>, older: readonly PictureTicket[], joins: readonly Join[], count: number): { count: number; columnOf: ReadonlyMap<PictureTicket, number> } {
  const columnOf = new Map(placed);
  const freeUntilMs = Array.from({ length: count }, () => Infinity);
  for (const [{ beganMs }, column] of placed) freeUntilMs[column] = Math.min(freeUntilMs[column] ?? Infinity, beganMs);
  const newestFirst = older.toSorted((one, other) => other.endedMs - one.endedMs || other.number.localeCompare(one.number, 'en', { numeric: true }));
  for (const ticket of newestFirst) {
    const joinedTo = joins.flatMap(({ later, earlier }) => (later === ticket ? [columnOf.get(earlier)] : earlier === ticket ? [columnOf.get(later)] : [])).filter((column) => column !== undefined);
    let best = { column: freeUntilMs.length, cost: Infinity };
    freeUntilMs.forEach((untilMs, column) => {
      if (untilMs < ticket.endedMs) return;
      const cost = column * LEFT_PULL_ALONE + joinedTo.reduce((sum, other) => sum + Math.abs(other - column), 0);
      if (cost < best.cost) best = { column, cost };
    });
    columnOf.set(ticket, best.column);
    freeUntilMs[best.column] = ticket.beganMs;
  }
  return { count: freeUntilMs.length, columnOf };
}
