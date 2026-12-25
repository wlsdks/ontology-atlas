import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button, Surface } from '@/shared/ui';
import { menuRow, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { JobWork } from '../model/job-work';

/** For a work taught before its job could say so: a person points at the job. None is suggested. */
export function TaughtBefore({ work, jobs, onChoose }: { work: string; jobs: readonly JobWork[]; onChoose: (id: string) => void }) {
  const t = useTranslations('teachAi.first');
  const [isOpen, setIsOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const press = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => {
    setIsOpen(false);
    press.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!isOpen) return undefined;
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [isOpen]);
  useEscapeLayer({ open: isOpen, onEscape: close });
  // The menu mounts after `open` turns true, so its first item takes the focus as it mounts.
  const focusOnMount = useCallback((item: HTMLElement | null) => item?.focus({ preventScroll: true }), []);
  const walk = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') return setIsOpen(false);
    const item = menuItemForKey(event.currentTarget, event.key);
    if (!item) return undefined;
    event.preventDefault();
    event.stopPropagation();
    item.focus();
    return undefined;
  };
  return (
    <div className="mt-7 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-[color:var(--color-divider)] pt-4" data-testid="teach-taught-before">
      <p className="min-w-0 text-body leading-body text-[color:var(--color-text-tertiary)] wrap-anywhere">{t('already', { work })}</p>
      <div ref={box} className="relative">
        <Button ref={press} size="xs" variant="outline" aria-haspopup="menu" aria-expanded={isOpen} aria-controls={isOpen ? id : undefined} onClick={() => setIsOpen(!isOpen)} data-testid="teach-pick-job">
          {t('pickJob')}
          <ChevronDown size={ICON_SIZE.md} aria-hidden />
        </Button>
        <Surface
          open={isOpen}
          id={id}
          origin="top left"
          role="menu"
          aria-label={t('pickJob')}
          {...transientSurface('anchored')}
          className={cn(menuSurface('app'), 'absolute top-full left-0 z-10 mt-1 max-h-64 w-75 overflow-y-auto border-[color:var(--color-border-strong)] bg-[color:var(--color-frame)]')}
        >
          <div onKeyDown={walk}>
            {jobs.map((job, index) => (
              <button key={job.id} ref={index === 0 ? focusOnMount : undefined} type="button" role="menuitem" tabIndex={-1} title={job.name} onClick={() => { setIsOpen(false); onChoose(job.id); }} className={menuRow('app')}>
                <span className="min-w-0 flex-1 truncate">{job.name}</span>
              </button>
            ))}
          </div>
        </Surface>
      </div>
    </div>
  );
}
