import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { CODE, TEXT_ACT, WELL } from '../panel-parts';

/** The whole text a press sends, folded under one line; `beside` stands before that line. */
export function PromptDisclosure({ prompt, beside, children }: { prompt: string | null; beside?: ReactNode; children?: ReactNode }) {
  const t = useTranslations('grayArea');
  const block = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  // Opened, the text is longer than the room above the answers.
  useEffect(() => {
    const room = block.current?.closest('[data-answer-room]');
    if (seen && room) room.scrollTop = room.scrollHeight;
  }, [seen]);
  return (
    <div ref={block} className="flex w-full flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {beside}
        <button type="button" aria-expanded={seen} className={cn(TEXT_ACT, 'no-underline')} onClick={() => setSeen(!seen)}>
          {t('seePrompt')}<ChevronDown size={ICON_SIZE.sm} aria-hidden className={cn(seen && 'rotate-180')} />
        </button>
      </div>
      {seen && prompt ? <>
        <pre data-testid="gray-area-exact-request" tabIndex={0} className={cn(CODE, WELL, 'atlas-scroll-quiet max-h-40 w-full overflow-y-auto whitespace-pre-wrap p-2 text-[color:var(--map-panel-text-secondary)] [overflow-wrap:anywhere]')}>{prompt}</pre>
        {children}
      </> : null}
    </div>
  );
}
