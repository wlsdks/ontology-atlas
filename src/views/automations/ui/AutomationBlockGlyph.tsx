import { BadgeCheck, CalendarClock, Cable, FilePen, FileSearch, Lightbulb, ListChecks, Map as MapIcon, ScanSearch, type LucideIcon } from 'lucide-react';

import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { ChainBlock } from '../model/automation-chain';
import styles from './automation-builder.module.css';

const BLOCK_ICONS: Record<ChainBlock, LucideIcon> = {
  schedule: CalendarClock,
  checkSources: FileSearch,
  importService: Cable,
  recheckConcepts: ScanSearch,
  reviewOntology: Lightbulb,
  checkMap: MapIcon,
  leaveForReview: ListChecks,
  writeDraft: FilePen,
  markAccurate: BadgeCheck,
};

/** The small tile that tells blocks apart by shape before their names are read. */
export function AutomationBlockGlyph({ block }: { block: ChainBlock }) {
  const Icon = BLOCK_ICONS[block];
  return <span aria-hidden className={styles.glyph}><Icon size={ICON_SIZE.lg} /></span>;
}
