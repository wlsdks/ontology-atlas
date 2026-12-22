import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useRouter } from '@tanstack/react-router';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { shouldShowOutlineRail } from '@/widgets/doc-reading-pane';
import type { VaultDocDetail } from '@/entities/docs-vault';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';

type VaultHeading = VaultDocDetail['headings'][number];

const NO_HEADINGS: VaultHeading[] = [];

export function useDocOutline({
  docHeadings = NO_HEADINGS,
  setActiveHeadingSlug,
  paintedDoc,
}: {
  docHeadings: VaultHeading[] | undefined;
  setActiveHeadingSlug: (slug: string | null) => void;
  /** The document whose body stands on the page; `null` before the first. */
  paintedDoc: string | null;
}) {
  const router = useRouter();
  // The router looks for the address's heading as soon as the page is drawn, before the body was read, and never again.
  const landed = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (paintedDoc === null || landed.current === paintedDoc) return;
    landed.current = paintedDoc;
    const { hash } = router.latestLocation;
    if (hash) document.getElementById(hash)?.scrollIntoView({ block: 'start' });
  }, [paintedDoc, router]);
  const reducedMotion = usePrefersReducedMotion();
  const replaceSearch = useReplaceSearch();
  const outlineHeadings = useMemo(() => {
    const headings = docHeadings.filter((h) => h.depth >= 2 && h.depth <= 3);
    const totals = new Map<string, number>();
    for (const heading of headings) {
      totals.set(heading.text, (totals.get(heading.text) ?? 0) + 1);
    }
    const seen = new Map<string, number>();
    return headings.map((heading) => {
      const occurrence = (seen.get(heading.text) ?? 0) + 1;
      seen.set(heading.text, occurrence);
      return {
        ...heading,
        duplicate: (totals.get(heading.text) ?? 0) > 1,
        occurrence,
      };
    });
  }, [docHeadings]);
  const showOutlineRail = shouldShowOutlineRail(outlineHeadings.length);
  const handleHeadingNavigate = useCallback(
    (slug: string) => {
      document
        .getElementById(slug)
        ?.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
      setActiveHeadingSlug(slug);
      replaceSearch((previous) => previous, { hash: slug });
    },
    [reducedMotion, replaceSearch, setActiveHeadingSlug],
  );
  return { outlineHeadings, showOutlineRail, handleHeadingNavigate };
}
