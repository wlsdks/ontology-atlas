import { motion } from 'framer-motion';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { OutlineFolder } from '@/shared/lib/open-vault/tree-facts-protocol';
import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION, STAGGER } from '@/shared/motion';

import { folderHolding, placeFolderStar, starHeight, type StarFolder, type StarSize } from '../model/folder-star';
import { RestingLight } from './RestingLight';

/** The widest and tallest the picture grows; a larger window gives the rest to the ground. */
const MOST: StarSize = { width: 640, height: 300 };
/** The least a picture asks for, so one folder still has the project's light round it. */
const CALM_HEIGHT = 170;
/** The light the Map lays behind a project and a domain. */
const LIGHT_PX = { project: 118, folder: 94 };
/** Below this there is no room for names, and the words stand alone. */
const LEAST_HEIGHT = 150;
/** Names at the top and bottom rows keep inside the box. */
const EDGE_PX = 14;
const PROJECT_DOT = 9;
const DOT = { least: 3, most: 5 };

/** Falls off as the Map's own light does. */
const LIGHT_STOPS = [0, 0.15, 0.3, 0.5, 0.75, 1].map((at) => [at, 0.15 * Math.exp(-4.2 * at * at) * (1 - at)] as const);

const HALO = { textShadow: '0 0 3px var(--map-graph-halo), 0 0 3px var(--map-graph-halo), 0 0 6px var(--map-graph-halo)' };

/** Projects whose picture has drawn in since launch: coming back finds it standing. */
const arrived = new Set<string>();

const radiusOf = (folder: StarFolder) => (folder.path === '' ? PROJECT_DOT : DOT.least + (DOT.most - DOT.least) * folder.weight);

function useBox() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<StarSize | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = () => setBox((was) => {
      const now = { width: Math.min(MOST.width, element.clientWidth), height: Math.min(MOST.height, element.clientHeight) };
      return was && was.width === now.width && was.height === now.height ? was : now;
    });
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, box] as const;
}

/**
 * The project's own folders in the Map's hand, before it is a map: its name in the middle, a plain
 * dot per folder and a thin line to what holds it. No kind mark, since a folder is not a concept.
 * While an agent reads, the folder of the file it reads is the bright one, and the folders it has
 * read a file of stay brighter than the rest.
 */
export function FolderStar({ project, folders, ready, label, reading, read, isAtRest }: {
  /** The project's name, and the key its arrival is remembered by. */
  project: string;
  folders: readonly OutlineFolder[];
  ready: boolean;
  label: string;
  reading: string | null;
  read: ReadonlySet<string>;
  /** Nothing is asked of an agent and nothing failed: a light may pass now and then. */
  isAtRest: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const lightId = useId();
  const [boxRef, box] = useBox();
  const [arrives] = useState(() => !arrived.has(project));
  const star = useMemo(
    () => (box ? placeFolderStar(project, folders, { width: box.width, height: box.height - EDGE_PX * 2 }) : []),
    [box, folders, project],
  );
  const byPath = useMemo(() => new Map(star.map((folder) => [folder.path, folder])), [star]);
  const readFolders = useMemo(() => new Set([...read].map((file) => folderHolding(file, star))), [read, star]);
  const current = reading === null ? null : folderHolding(reading, star);
  const shown = ready && box !== null && box.height >= LEAST_HEIGHT;
  const enters = arrives && !reduced;

  const wanted = Math.min(MOST.height, Math.max(CALM_HEIGHT, starHeight(folders) + EDGE_PX * 2));
  const holders = star.filter((folder) => folder.path === '' || star.some(({ parent }) => parent === folder.path));

  return (
    <div ref={boxRef} role="img" aria-label={label} data-testid="map-start-picture" data-map-start-art className="relative min-h-0 w-full flex-1" style={{ maxHeight: wanted }}>
      {shown ? (
        <div key={String(reduced)} aria-hidden className="absolute top-1/2 left-1/2">
          <svg width={box.width} height={box.height} viewBox={`${-box.width / 2} ${-box.height / 2} ${box.width} ${box.height}`} className="absolute -translate-x-1/2 -translate-y-1/2 overflow-visible" fill="none">
            <defs>
              <radialGradient id={lightId}>
                {LIGHT_STOPS.map(([offset, opacity]) => <stop key={offset} offset={offset} stopColor="var(--map-graph-name)" stopOpacity={opacity} />)}
              </radialGradient>
            </defs>
            {holders.map((folder) => (
              <motion.circle
                key={folder.path}
                cx={folder.x} cy={folder.y} r={folder.path === '' ? LIGHT_PX.project : LIGHT_PX.folder}
                fill={`url(#${lightId})`}
                initial={enters ? { opacity: 0 } : false}
                animate={{ opacity: 1 }}
                transition={enters ? MOTION.slow : MOTION.settle}
              />
            ))}
            {star.map((folder, index) => {
              const from = folder.parent === null ? undefined : byPath.get(folder.parent);
              if (!from) return null;
              const onTheWay = current !== null && (current === folder.path || current.startsWith(`${folder.path}/`));
              return (
                <motion.line
                  key={folder.path}
                  x1={from.x} y1={from.y} x2={folder.x} y2={folder.y}
                  stroke="var(--map-graph-name)"
                  strokeWidth="1.1"
                  initial={enters ? { pathLength: 0, opacity: 0 } : false}
                  animate={{ pathLength: 1, opacity: onTheWay ? 0.66 : 0.26 }}
                  transition={enters ? { ...MOTION.slow, delay: index * STAGGER } : MOTION.settle}
                />
              );
            })}
            {isAtRest && !reduced ? <RestingLight star={star} /> : null}
            {star.map((folder, index) => {
              const isCurrent = current !== null && folder.path === current;
              const radius = radiusOf(folder);
              const strength = isCurrent || folder.path === '' ? 1 : readFolders.has(folder.path) ? 0.92 : 0.62;
              return (
                <g key={folder.path}>
                  <circle cx={folder.x} cy={folder.y} r={radius + 2.5} fill="var(--color-map-ground)" />
                  <motion.circle
                    data-folder={folder.path}
                    data-reading={isCurrent || undefined}
                    data-read={readFolders.has(folder.path) || undefined}
                    cx={folder.x} cy={folder.y} r={radius}
                    fill={isCurrent ? 'var(--map-graph-name-strong)' : 'var(--map-graph-name)'}
                    initial={enters ? { opacity: 0 } : false}
                    animate={{ opacity: strength }}
                    transition={enters ? { ...MOTION.slow, delay: index * STAGGER } : MOTION.settle}
                    onAnimationComplete={index === star.length - 1 ? () => arrived.add(project) : undefined}
                  />
                  <motion.circle
                    cx={folder.x} cy={folder.y} r={radius + 5}
                    stroke="var(--map-graph-arc)" strokeWidth="1.5"
                    initial={false}
                    animate={{ opacity: isCurrent ? 0.5 : 0 }}
                    transition={MOTION.settle}
                  />
                </g>
              );
            })}
          </svg>
          {star.map((folder, index) => (
            <FolderName key={folder.path} folder={folder} room={box.width / 2} delay={enters ? index * STAGGER : null} bright={folder.path === current || readFolders.has(folder.path)} file={folder.path === current ? reading : null} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function FolderName({ folder, room, delay, bright, file }: { folder: StarFolder; room: number; delay: number | null; bright: boolean; file: string | null }) {
  // The ring of the folder being read stands inside the gap.
  const gap = radiusOf(folder) + 10;
  const isProject = folder.path === '';
  const place = folder.side === 'above'
    ? { left: folder.x, top: folder.y - gap, transform: 'translate(-50%, -100%)' }
    : folder.side === 'corner'
      // Clear of the lines going up from it, on the line to the project.
      ? { left: folder.x + 17, top: folder.y - 3, transform: 'translateY(-100%)' }
    : folder.side === 'right'
      ? { left: folder.x + gap, top: folder.y, transform: 'translateY(-50%)', maxWidth: room - folder.x - gap }
      : { right: -folder.x + gap, top: folder.y, transform: 'translateY(-50%)', maxWidth: room + folder.x - gap };
  return (
    <motion.div
      className={cn('absolute w-max', folder.side === 'left' && 'text-right')}
      style={{ ...place, ...HALO }}
      initial={delay === null ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={delay === null ? MOTION.settle : { ...MOTION.slow, delay }}
    >
      <span
        title={isProject ? undefined : folder.path}
        className={cn(
          'block truncate transition-colors duration-[var(--motion-settle)]',
          isProject
            ? 'text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--map-graph-name-strong)]'
            : cn('text-label leading-label font-[var(--font-weight-emphasis)]', bright ? 'text-[color:var(--map-graph-name-strong)]' : 'text-[color:var(--color-text-tertiary)]'),
        )}
      >
        {folder.label}
      </span>
      {file !== null && file !== folder.path ? (
        <span data-testid="map-start-file" className={cn('absolute top-full block w-max max-w-[14rem] truncate font-mono text-caption leading-label text-[color:var(--map-graph-arc)]', folder.side === 'left' ? 'right-0' : 'left-0')}>
          {file.slice(file.lastIndexOf('/') + 1)}
        </span>
      ) : null}
    </motion.div>
  );
}
