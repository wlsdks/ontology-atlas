import { between, easeOut, mix, smooth } from '../scene/easing';

/** What the receipt's part of the page shows at one place of the finger's way through it, from 0 to 1. */
export interface StoryPose {
  /** How much of the slip is out, as evenly as the finger pulls, and how far the light has burned through it. */
  printed: number;
  burnt: number;
  /** The three sentences: how clearly each is seen, and how far it stands under its place, in pixels. */
  words: readonly { seen: number; under: number }[];
  /** The air behind the picture, warm once the slip burns. */
  glow: number;
  /** The slip on its way to the computer; null while it stands in the machine. */
  flight: Flight | null;
}

export interface Flight {
  /** The way from the machine to the card's place, and the arc it takes above it. */
  gone: number;
  arc: number;
  /** How far the slip has taken the card's height. */
  stretched: number;
  /** It turns over once: paper up to the edge, the card from there. Degrees about its upright axis. */
  side: 'paper' | 'card';
  turned: number;
  /** The machine sinks out of the picture. */
  sunk: number;
  machine: number;
  /** The computer comes, opens its lid and wakes. */
  computer: { seen: number; rises: number; opened: number; dark: number };
}

const PRINTED_AT = 0.33;
const BURNS = [0.35, 0.56] as const;
const FLIES = [0.62, 0.92] as const;
const WORDS_MOVE = 24;

/** One sentence is gone before the next comes: two never stand in one place. */
const sentence = (at: number, comes: readonly [number, number] | null, goes: readonly [number, number] | null) => {
  const here = comes ? between(at, ...comes) : 1;
  const left = goes ? between(at, ...goes) : 0;
  return { seen: here * (1 - left), under: WORDS_MOVE * (1 - easeOut(here)) - WORDS_MOVE * smooth(left) };
};

/** `alone` is how much of the slip has come out by itself, from 0 to 1; the finger pulls out the rest. */
export function storyAt(at: number, alone: number): StoryPose {
  const burnt = between(at, ...BURNS);
  const way = between(at, ...FLIES);
  return {
    printed: mix(alone, 1, between(at, 0, PRINTED_AT)),
    burnt,
    words: [
      sentence(at, null, [0.33, 0.355]),
      sentence(at, [0.36, 0.41], [0.59, 0.62]),
      sentence(at, [0.625, 0.66], null),
    ],
    glow: mix(0.55 * between(burnt, 0.3, 1), 1, between(way, 0.3, 0.8)),
    flight: way === 0 ? null : flightAt(way),
  };
}

function flightAt(way: number): Flight {
  const gone = smooth(between(way, 0, 0.72));
  const turn = between(way, 0.6, 0.94);
  const isPaper = turn < 0.5;
  return {
    gone,
    arc: Math.sin(Math.PI * gone),
    stretched: smooth(between(way, 0.4, 0.72)),
    side: isPaper ? 'paper' : 'card',
    // As fast on both sides of the edge, or it would stop there and start again.
    turned: isPaper ? 90 * (turn * 2) ** 2 : -90 * (2 - turn * 2) ** 2,
    sunk: smooth(between(way, 0, 0.4)),
    machine: 1 - between(way, 0.04, 0.22),
    computer: {
      seen: between(way, 0.06, 0.22),
      rises: 1 - easeOut(between(way, 0.05, 0.6)),
      opened: easeOut(between(way, 0.12, 0.62)),
      dark: 1 - between(way, 0.45, 0.75),
    },
  };
}

/** The picture follows the finger `behindMs` behind it, equally fast on every screen, and arrives. */
export function follow(at: number, wanted: number, elapsedMs: number, behindMs: number): number {
  const next = wanted + (at - wanted) * Math.exp(-elapsedMs / behindMs);
  return Math.abs(wanted - next) < 0.0004 ? wanted : next;
}
