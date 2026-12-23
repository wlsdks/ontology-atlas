import { BadgeCheck, CalendarClock, Download, FilePen, Inbox, Lightbulb, ListChecks, RefreshCw, Scale, type LucideIcon } from 'lucide-react';

import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { ChainBlock } from '../model/automation-chain';
import styles from './automation-builder.module.css';

/** One picture for each block, on the builder and on the rows that lead to it. */
export const BLOCK_ICONS: Record<ChainBlock, LucideIcon> = {
  schedule: CalendarClock,
  checkSources: Scale,
  importService: Download,
  recheckConcepts: RefreshCw,
  reviewOntology: Lightbulb,
  checkMap: ListChecks,
  leaveForReview: Inbox,
  writeDraft: FilePen,
  markAccurate: BadgeCheck,
};

/** The small tile that tells blocks apart by shape before their names are read. */
export function AutomationBlockGlyph({ block }: { block: ChainBlock }) {
  const Icon = BLOCK_ICONS[block];
  return <span aria-hidden className={styles.glyph}><Icon size={ICON_SIZE.lg} /></span>;
}
