import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { deadline, type CancelDelay } from "@/shared/lib/scheduling/delays";
import { usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { cn } from "@/shared/lib/cn";
import type { AgentRing, AgentVerb } from "../../model/ambient/agent-marks/agent-marks";
import type { Box, Point } from "../../dial/dial-shapes";
import { lastDrawnNames } from "../frame";
import { DRAWN_INK, framePlan } from "../frame/state";
import { RING_GAP_PX, type AgentMotion, type RingSpot, type TagTurn } from "./agent-motion";
import { edgePlace, hiddenPlace, sideOffset, tagSide, type TagObstacle, type TagSide } from "./tag-place";

/** What the tags say, in the reader's language. */
export interface AgentTagWords {
  verb(verb: AgentVerb, count: number): string;
  waiting: string;
  notShown: string;
  show(name: string): string;
}

/** `beside`: at its mark; `edge`: the concept is out of view; `hidden`: the map draws no mark for it. */
type Stand = "beside" | "edge" | "hidden";

interface TagSaid {
  key: string;
  concept: string;
  conceptName: string;
  who: string | null;
  name: string | null;
  verb: string;
  file: string | null;
  note: string | null;
  waiting: boolean;
  stand: Stand;
}

/** The names the frame drew, as boxes on screen, and the concepts they name. */
function drawnNames(): { boxes: TagObstacle[]; named: Set<string> } {
  const boxes: TagObstacle[] = [];
  const named = new Set<string>();
  for (const { name, x, y, fading } of lastDrawnNames()) {
    if (fading) continue;
    const ox = x - name.dx;
    const oy = y - name.dy;
    boxes.push({
      kind: name.role === "domain" || name.role === "project" ? "domain" : "name",
      box: { minX: ox + name.box.minX, maxX: ox + name.box.maxX, minY: oy + name.box.minY, maxY: oy + name.box.maxY },
    });
    if (name.role !== "units") named.add(name.id);
  }
  return { boxes, named };
}

/** Every mark and name the frame drew, for a tag to stand clear of. A mark counts with the ring it may carry. */
function drawnObstacles(): TagObstacle[] {
  const obstacles = drawnNames().boxes;
  const add = (kind: TagObstacle["kind"], { x, y }: Point, r: number) => obstacles.push({ kind, box: { minX: x - r, maxX: x + r, minY: y - r, maxY: y + r } });
  for (const disc of framePlan.domains) add("domain", disc, disc.r + RING_GAP_PX);
  for (const disc of framePlan.project) add("domain", disc, disc.r + RING_GAP_PX);
  for (const disc of framePlan.discs) add("mark", disc, disc.r + RING_GAP_PX);
  for (const dot of framePlan.dots) if (dot.alpha > DRAWN_INK) add("dot", dot, dot.r);
  return obstacles;
}

function standOf(spot: RingSpot, free: Box): Stand {
  if (!spot.drawn) return "hidden";
  return spot.x >= free.minX && spot.x <= free.maxX && spot.y >= free.minY && spot.y <= free.maxY ? "beside" : "edge";
}

/**
 * The words beside each agent's ring. They are set in the page, over the canvas, so a file name is
 * real type; where they stand is written straight onto the element after each painted frame, so
 * they move with the map without a render.
 */
export function AgentTags({ motion, words, nameOf, onShow, canvasRef }: {
  motion: AgentMotion;
  words: AgentTagWords;
  nameOf: (concept: string) => string;
  onShow: (concept: string) => void;
  canvasRef: RefObject<HTMLCanvasElement | null>;
}) {
  const [said, setSaid] = useState<readonly TagSaid[]>([]);
  const saidRef = useRef(said);
  const elements = useRef(new Map<string, HTMLElement>());
  const places = useRef(new Map<string, { concept: string; side: TagSide }>());
  const shownTurns = useRef(new Map<string, AgentRing>());

  const place = useRef(() => {});
  useLayoutEffect(() => {
    place.current = () => {
      const { free, chrome } = motion.room;
      let drawn: readonly TagObstacle[] | null = null;
      for (const tag of saidRef.current) {
        const element = elements.current.get(tag.key);
        const spot = motion.spots.get(tag.key);
        if (!element || !free) continue;
        const size = { w: element.offsetWidth, h: element.offsetHeight };
        let at: Point;
        if (tag.stand === "hidden") at = hiddenPlace(size, free, chrome);
        else if (!spot) continue;
        else if (tag.stand === "edge") {
          const edge = edgePlace(spot, size, free, chrome);
          element.style.setProperty("--agent-tag-toward", `${edge.angle}rad`);
          at = edge;
        } else {
          drawn ??= drawnObstacles();
          const known = places.current.get(tag.key);
          const side = tagSide(spot, size, free, drawn, chrome, known?.concept === tag.concept ? known.side : null);
          places.current.set(tag.key, { concept: tag.concept, side });
          const offset = sideOffset(side, spot.r, size);
          at = { x: spot.x + offset.x, y: spot.y + offset.y };
        }
        element.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
      }
    };
    // New words were measured by the commit that set them.
    place.current();
  });

  useEffect(() => {
    let timer: CancelDelay | null = null;
    const sayable = (turn: TagTurn, now: number): AgentRing | null => {
      const shown = shownTurns.current.get(turn.agentId);
      if (turn.gone || (turn.hideAt !== null && now >= turn.hideAt)) return null;
      if (now >= turn.showAt) return turn.call;
      // The words of the call before stay until the next one's come, while the ring stands where it stood.
      return shown?.concept === turn.call.concept ? shown : null;
    };
    const read = () => {
      timer?.();
      timer = null;
      const now = performance.now();
      const { free } = motion.room;
      const { named } = drawnNames();
      const next: TagSaid[] = [];
      let wakeAt = Infinity;
      for (const turn of motion.tagTurns()) {
        for (const at of [turn.showAt, turn.hideAt]) if (at !== null && at > now && !turn.gone) wakeAt = Math.min(wakeAt, at);
        const spot = motion.spots.get(turn.agentId);
        const call = free && spot ? sayable(turn, now) : null;
        if (!call || !spot || !free) {
          shownTurns.current.delete(turn.agentId);
          continue;
        }
        shownTurns.current.set(turn.agentId, call);
        const stand = standOf(spot, free);
        const beside = next.find((tag) => tag.concept === call.concept);
        if (beside) {
          // Two agents on one concept share its ring and its words.
          beside.who = [beside.who, call.agentName].filter(Boolean).join(", ");
          continue;
        }
        const waiting = call.state === "waiting";
        const elsewhere = stand === "edge" && !motion.burstOutside(call.callId, free);
        const verb = waiting ? words.waiting : words.verb(call.verb, elsewhere ? 1 : call.count);
        next.push({
          key: turn.agentId, concept: call.concept, conceptName: nameOf(call.concept), who: call.agentName, verb, waiting, stand,
          // A call that reads many stands for all of them, not for the one its ring is on.
          name: stand === "beside" && (named.has(call.concept) || (call.verb === "reading" && call.count > 1 && !waiting)) ? null : nameOf(call.concept),
          file: stand === "beside" ? call.file : null,
          note: stand === "hidden" ? words.notShown : null,
        });
      }
      if (JSON.stringify(next) !== JSON.stringify(saidRef.current)) {
        saidRef.current = next;
        setSaid(next);
      } else place.current();
      if (wakeAt < Infinity) timer = deadline(read, wakeAt - now);
    };
    const stop = motion.watchPaint(read);
    read();
    return () => {
      timer?.();
      stop();
    };
  }, [motion, words, nameOf]);

  const keys = useKeptKeys(said);
  return keys.map(({ tag, open }) => (
    <AgentTag key={tag.key} tag={tag} open={open} words={words} onShow={onShow} canvasRef={canvasRef} hold={(element) => {
      if (element) {
        elements.current.set(tag.key, element);
        place.current();
      } else elements.current.delete(tag.key);
    }} />
  ));
}

/** Each agent's last words, kept while they fade out. */
function useKeptKeys(said: readonly TagSaid[]): { tag: TagSaid; open: boolean }[] {
  const [kept, setKept] = useState<readonly TagSaid[]>(said);
  if (said.some((tag) => !kept.includes(tag))) setKept([...kept.filter((old) => !said.some((tag) => tag.key === old.key)), ...said]);
  return kept.map((tag) => ({ tag, open: said.includes(tag) }));
}

const TAG = cn(
  "absolute left-0 top-0 flex w-max items-center gap-[7px] rounded-[var(--radius-chip)] border bg-[color:var(--color-elevated)] px-[9px] py-[5px]",
  "text-label leading-[var(--leading-label)] whitespace-nowrap",
);

function AgentTag({ tag, open, words, onShow, canvasRef, hold }: {
  tag: TagSaid; open: boolean; words: AgentTagWords; onShow: (concept: string) => void; canvasRef: RefObject<HTMLCanvasElement | null>; hold: (element: HTMLElement | null) => void;
}) {
  const { mounted, exiting } = usePanelPresence(open);
  const focused = useRef(false);
  const isButton = mounted && open && tag.stand === "edge";
  useEffect(() => {
    // A button that goes while the keyboard stands on it hands it to the map rather than to nothing.
    if (!isButton) return;
    const map = canvasRef.current;
    return () => {
      if (!focused.current) return;
      focused.current = false;
      map?.focus({ preventScroll: true });
    };
  }, [isButton, canvasRef]);
  if (!mounted) return null;
  const secondary = "text-[color:var(--color-text-secondary)]";
  const parts = (
    <>
      {tag.stand === "edge" ? (
        <svg aria-hidden width={12} height={12} viewBox="0 0 12 12" fill="none" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"
          className={tag.waiting ? "text-[color:var(--color-status-warning)]" : "text-[color:var(--map-amber-hub)]"} style={{ rotate: "var(--agent-tag-toward, 0rad)" }}>
          <path stroke="currentColor" d="M1.5 6h9M6.5 2l4 4-4 4" />
        </svg>
      ) : null}
      {tag.who ? <span className={secondary}>{tag.who}</span> : null}
      {tag.name ? <span className={cn("max-w-[260px] truncate", secondary)}>{tag.name}</span> : null}
      <span className={tag.waiting ? "text-[color:var(--color-status-warning)]" : "text-[color:var(--color-text-primary)]"}>{tag.verb}</span>
      {tag.file ? <span className={cn("max-w-[260px] truncate font-mono", secondary)}>{tag.file}</span> : null}
      {tag.note ? <span className={secondary}>{tag.note}</span> : null}
    </>
  );
  const shared = {
    ref: hold,
    "data-agent-tag": tag.stand,
    "data-state": exiting || !open ? "closed" : "open",
    className: cn(TAG, "overlay-fade-only motion-reduce:animate-none! motion-reduce:data-[state=closed]:hidden", tag.waiting ? "border-[color:var(--color-amber-source-a30)]" : "border-[color:var(--color-border-strong)]"),
  };
  if (tag.stand === "edge") {
    return (
      <button type="button" {...shared} className={cn(shared.className, "hover:bg-[image:linear-gradient(var(--color-overlay-2),var(--color-overlay-2))]")} aria-label={words.show(tag.conceptName)}
        onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; }} onClick={() => onShow(tag.concept)}>
        {parts}
      </button>
    );
  }
  return <div aria-hidden {...shared} className={cn(shared.className, "pointer-events-none")}>{parts}</div>;
}
