/**
 * What no Flat layout draws, as a map request asks for it and its reply says it: an open branch, and
 * a map without a domain. The format is `src-tauri/crates/map-model/src/wire/branch.rs`.
 */
import type { ExpandStructure } from '@/shared/lib/preferences/expand-preferences';

import { BRANCH_VIEW, ReplyReader, writeViewPart, type RequestWriter, type ViewPart } from './map-wire';

/** The distances a dial is set out by. */
export interface DialPitches {
  pitch: number;
  /** Between the concepts no domain holds, in pitches. */
  orphanPitch: number;
  spiralC: number;
  spiralK0: number;
}

interface RingTiers {
  domain: number;
  capability: number;
  element: number;
}

export interface RingSettings {
  rings: RingTiers;
  radii: RingTiers & { project: number };
  /** The most children a fan holds; a parent of more sets them out as `structure` says. */
  fanMost: number;
  structure: ExpandStructure;
}

/** A branch on rings by depth, its own concept first. */
export interface BranchRingSettings extends RingSettings {
  /** The first ring of a branch one, two, and three or more deep. */
  fill: readonly [number, number, number];
  members: readonly { id: string; parent: string | null; depth: number }[];
}

/** A map on rings by kind. */
export interface MapRingSettings extends RingSettings {
  /** Whether a person can open what is folded. */
  foldsOpen: boolean;
  /** One for each concept, in the folder's order. */
  concepts: readonly { parent: string | null; folded: boolean }[];
}

export interface LayoutPlace {
  x: number;
  y: number;
}

/** A dial as Rust sets it out; ids are of the concepts asked about. */
export interface DialReply {
  previewRows: number;
  extent: { minX: number; minY: number; maxX: number; maxY: number };
  orphans: { centre: LayoutPlace; radius: number };
  clusters: {
    domainId: string;
    chip: LayoutPlace;
    side: -1 | 1;
    pair: number;
    corridorX: number;
    footprint: number;
    /** A capability, or with `null` the elements the domain holds itself. */
    items: ({ id: string | null } & LayoutPlace)[];
  }[];
  /** The concepts no cluster places. */
  places: ({ id: string } & LayoutPlace)[];
  /** The model's reply about the same concepts (`answeredMapModel`). */
  model: Uint8Array;
}

const DIAL = 0;
const BRANCH_RINGS = 1;
const MAP_RINGS = 2;

const NONE = 0xffff_ffff;
const STRUCTURE_BYTE: Readonly<Record<ExpandStructure, number>> = { disc: 0, fan: 1, ring: 2, column: 3 };

const POINT_BYTES = 16;
const PLACE_BYTES = 4 + POINT_BYTES;
/** A cluster with no items. */
const CLUSTER_BYTES = 4 + POINT_BYTES + 1 + 4 + 8 + 8 + 4;

/** A dial of the request's scope. */
export function writeDialPart({ pitch, orphanPitch, spiralC, spiralK0 }: DialPitches): ViewPart {
  return writeViewPart(new Map(), (out) => {
    out.u8(DIAL);
    for (const value of [pitch, orphanPitch, spiralC, spiralK0]) out.f64(value);
  });
}

function writeRings(out: RequestWriter, { rings, radii, fanMost, structure }: RingSettings): void {
  for (const value of [rings.domain, rings.capability, rings.element]) out.f64(value);
  for (const value of [radii.project, radii.domain, radii.capability, radii.element]) out.f64(value);
  out.u32(fanMost);
  out.u8(STRUCTURE_BYTE[structure]);
}

/** O(members). */
export function writeBranchRingsPart(conceptPlaces: ReadonlyMap<string, number>, settings: BranchRingSettings): ViewPart {
  return writeViewPart(conceptPlaces, (out, place) => {
    out.u8(BRANCH_RINGS);
    writeRings(out, settings);
    for (const firstRing of settings.fill) out.f64(firstRing);
    const index = new Map(settings.members.map(({ id }, at) => [id, at] as const));
    out.u32(settings.members.length);
    for (const { id, parent, depth } of settings.members) {
      out.u32(place(id));
      out.u32((parent === null ? undefined : index.get(parent)) ?? NONE);
      out.u32(depth);
    }
  });
}

/** O(concepts). A parent the map does not draw is none. */
export function writeMapRingsPart(conceptPlaces: ReadonlyMap<string, number>, settings: MapRingSettings): ViewPart {
  return writeViewPart(conceptPlaces, (out) => {
    out.u8(MAP_RINGS);
    writeRings(out, settings);
    out.flag(settings.foldsOpen);
    out.u32(settings.concepts.length);
    for (const { parent, folded } of settings.concepts) {
      out.u32((parent === null ? undefined : conceptPlaces.get(parent)) ?? NONE);
      out.flag(folded);
    }
  });
}

/** The places of rings, in the order the request listed their concepts. O(bytes). */
export function decodeRingsReply(bytes: Uint8Array): LayoutPlace[] {
  const read = new ReplyReader(bytes);
  read.head(BRANCH_VIEW);
  const places = Array.from({ length: read.count(POINT_BYTES) }, () => ({ x: read.f64(), y: read.f64() }));
  read.end();
  return places;
}

/** Reads a dial's reply over the ids of the concepts it was asked about. O(bytes). */
export function decodeDialReply(bytes: Uint8Array, ids: readonly string[]): DialReply {
  const read = new ReplyReader(bytes);
  const refused = () => read.refuse('a place outside the concepts');
  const id = () => ids[read.u32()] ?? refused();
  const item = () => {
    const at = read.u32();
    return at === NONE ? null : (ids[at] ?? refused());
  };
  const point = () => ({ x: read.f64(), y: read.f64() });
  const list = <Entry>(entryBytes: number, entry: () => Entry): Entry[] => Array.from({ length: read.count(entryBytes) }, entry);
  read.head(BRANCH_VIEW);
  const reply: DialReply = {
    previewRows: read.u32(),
    extent: { minX: read.f64(), minY: read.f64(), maxX: read.f64(), maxY: read.f64() },
    orphans: { centre: point(), radius: read.f64() },
    clusters: list(CLUSTER_BYTES, () => ({
      domainId: id(),
      chip: point(),
      side: read.flag() ? 1 : -1,
      pair: read.u32(),
      corridorX: read.f64(),
      footprint: read.f64(),
      items: list(PLACE_BYTES, () => ({ id: item(), ...point() })),
    })),
    places: list(PLACE_BYTES, () => ({ id: id(), ...point() })),
    model: read.bytesOf(read.count(1)),
  };
  read.end();
  return reply;
}
