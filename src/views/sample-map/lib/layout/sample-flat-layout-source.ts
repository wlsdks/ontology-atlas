import { codedFailure } from '@/shared/lib/failures/failure-code';
import type { FlatLayoutSource } from '@/shared/lib/open-vault/flat-layout-client';
import {
  encodeFlatLayoutRequest,
  type FlatLayoutReply,
  type FlatLayoutReplyCluster,
  type FlatLayoutRequest,
  type FlatLayoutWireFittedScales,
} from '@/shared/lib/open-vault/flat-layout-wire';

import { SAMPLE_LAYOUT_FRAMES, type SampleLayoutFrame, type SampleLayoutLocale, type SampleLayoutSize } from './sample-layout-frames';

/** The shape of a positions file; the writer and this reader change it together. */
export const SAMPLE_LAYOUT_FORMAT = 1;

/** One frame's settled layout as Rust answered it, ids as strings. */
interface SampleLayoutAnswer {
  compactTitles: boolean;
  fittedAt: FlatLayoutWireFittedScales | null;
  extent: FlatLayoutReply['extent'];
  /** `[id, x, y]` in the order the layout placed them. */
  positions: [string, number, number][];
  clusters: FlatLayoutReplyCluster[];
  orphanIds: string[];
}

/** `storefront.<locale>.json`, written by `node scripts/web/sample-layout/write-sample-layout.mjs`. */
export interface SampleLayoutFile {
  format: number;
  /** What the file was written from; the freshness contract compares it, the page does not. */
  inputs: string;
  /** `sampleLayoutModelDigest` of the request the file answers. */
  model: string;
  frames: Record<string, SampleLayoutAnswer>;
}

const POSITIONS: Record<SampleLayoutLocale, () => Promise<{ default: unknown }>> = {
  en: () => import('./storefront.en.json'),
  ko: () => import('./storefront.ko.json'),
  ja: () => import('./storefront.ja.json'),
  zh: () => import('./storefront.zh.json'),
};

/** A locale with no positions file of its own reads the English sample, as the sample loader does. */
export function sampleLayoutLocale(locale: string): SampleLayoutLocale {
  return Object.hasOwn(POSITIONS, locale) ? (locale as SampleLayoutLocale) : 'en';
}

/** Fetches a locale's positions on demand, so no other page carries them. */
export async function loadSampleLayoutFile(locale: string): Promise<SampleLayoutFile> {
  const file = await POSITIONS[sampleLayoutLocale(locale)]();
  return file.default as SampleLayoutFile;
}

/**
 * Sixteen hex digits naming a request's picture apart from its number, frame and pins: the model,
 * the domain order and the layout tokens, as the wire writes them. Two FNV-1a lanes, O(bytes); a
 * check for a file written from other inputs, not a defence against a crafted one.
 */
export function sampleLayoutModelDigest(request: FlatLayoutRequest): string {
  const { bytes } = encodeFlatLayoutRequest({ ...request, requestNumber: 0, frame: null, pins: null });
  let first = 0x811c9dc5;
  let second = 0x6a09e667;
  for (const byte of bytes) {
    first = Math.imul(first ^ byte, 0x01000193);
    second = Math.imul(second ^ byte, 0x5bd1e995);
    second ^= second >>> 15;
  }
  return [first, second].map((lane) => (lane >>> 0).toString(16).padStart(8, '0')).join('');
}

/** How far apart two positive numbers are on a log scale; 0 when equal. */
function logDistance(a: number, b: number): number {
  return Math.abs(Math.log(a / b));
}

/** Two aspects this close are one shape, and size decides between them. */
const SAME_ASPECT = 1e-9;

/**
 * The frame whose area is nearest the asked one in shape, then in size; the first frame when the
 * map has no area yet. O(frames).
 */
export function nearestSampleLayoutFrame(frames: readonly SampleLayoutFrame[], areaPx: SampleLayoutSize | null): SampleLayoutFrame {
  const first = frames[0];
  if (!first) throw new Error('the sample has no layout frame');
  if (!areaPx || !(areaPx.width > 0 && areaPx.height > 0)) return first;
  const aspect = areaPx.width / areaPx.height;
  const size = areaPx.width * areaPx.height;
  let best = first;
  let bestAspect = Infinity;
  let bestSize = Infinity;
  for (const frame of frames) {
    const byAspect = logDistance(aspect, frame.areaPx.width / frame.areaPx.height);
    const bySize = logDistance(size, frame.areaPx.width * frame.areaPx.height);
    if (byAspect < bestAspect - SAME_ASPECT || (Math.abs(byAspect - bestAspect) <= SAME_ASPECT && bySize < bestSize)) {
      best = frame;
      bestAspect = byAspect;
      bestSize = bySize;
    }
  }
  return best;
}

/** The first id the request draws that the answer gives no place, or null. O(ids). */
function unplacedId(request: FlatLayoutRequest, answer: SampleLayoutAnswer): string | null {
  const placed = new Set(answer.positions.map(([id]) => id));
  const items = new Set<string>();
  const elements = new Set<string>();
  const directOf = new Set<string>();
  for (const cluster of answer.clusters) {
    for (const item of cluster.items) {
      if (item.id === null) directOf.add(cluster.domainId);
      else items.add(item.id);
      for (const id of item.elementIds) elements.add(id);
    }
  }
  const { model } = request;
  for (const domain of model.domains) {
    if (!placed.has(domain.id)) return domain.id;
    if (domain.directElementIds.length > 0 && !directOf.has(domain.id)) return domain.id;
    for (const id of domain.directElementIds) if (!elements.has(id)) return id;
  }
  for (const capability of model.capabilities) {
    if (!items.has(capability.id)) return capability.id;
    for (const id of capability.elementIds) if (!elements.has(id)) return id;
  }
  for (const id of model.orphanIds) if (!placed.has(id)) return id;
  return null;
}

function replyOf(request: FlatLayoutRequest, answer: SampleLayoutAnswer): FlatLayoutReply {
  return {
    requestNumber: request.requestNumber,
    outcome: 'settled',
    durationUs: 0,
    compactTitles: answer.compactTitles,
    fittedAt: answer.fittedAt && { ...answer.fittedAt },
    extent: { ...answer.extent },
    positions: new Map(answer.positions.map(([id, x, y]) => [id, { x, y }])),
    clusters: answer.clusters.map((cluster) => ({
      domainId: cluster.domainId,
      footprint: cluster.footprint,
      items: cluster.items.map((item) => ({ id: item.id, x: item.x, y: item.y, elementIds: [...item.elementIds] })),
    })),
    orphanIds: [...answer.orphanIds],
  };
}

/**
 * `/sample`'s layout source: answers from positions Rust wrote ahead of time, for the frame nearest
 * the map's area. A file written for another model, domain order or tokens, or one that leaves a
 * drawn id without a place, is refused: `onRefused` is told, and the request rejects with
 * `layout-malformed`, so a stale file never draws. O(request bytes + ids) per request.
 */
export function createSampleFlatLayoutSource(file: SampleLayoutFile, locale: string, onRefused: () => void): FlatLayoutSource {
  const frames = SAMPLE_LAYOUT_FRAMES[sampleLayoutLocale(locale)];
  const refuse = (reason: string): Promise<never> => {
    onRefused();
    return Promise.reject(codedFailure('layout-malformed', `sample positions: ${reason}`));
  };
  return (request) => {
    if (file.format !== SAMPLE_LAYOUT_FORMAT) return refuse(`format ${file.format}, expected ${SAMPLE_LAYOUT_FORMAT}`);
    if (file.model !== sampleLayoutModelDigest(request)) return refuse('written for another sample, order or tokens');
    const frame = nearestSampleLayoutFrame(frames, request.frame?.areaPx ?? null);
    const answer = file.frames[frame.name];
    if (!answer) return refuse(`no answer for the ${frame.name} frame`);
    const unplaced = unplacedId(request, answer);
    if (unplaced !== null) return refuse(`no place for ${unplaced}`);
    return Promise.resolve(replyOf(request, answer));
  };
}
