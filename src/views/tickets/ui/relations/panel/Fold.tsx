import { useId, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { TextPress } from '@/shared/ui/controls/text-press';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** Words with a small chevron, and what they unfold under them. */
export function Fold({ label, isOpen, onToggle, className, children }: { label: string; isOpen: boolean; onToggle: () => void; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <>
      <TextPress aria-expanded={isOpen} aria-controls={id} onClick={onToggle} className={cn('gap-1.5', className)}>
        <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn('flex-none transition-transform motion-reduce:transition-none', isOpen && 'rotate-90')} />
        {label}
      </TextPress>
      <RowDisclosure open={isOpen} id={id}>{children}</RowDisclosure>
    </>
  );
}
