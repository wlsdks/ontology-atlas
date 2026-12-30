import { useTranslations } from 'use-intl';

import { MoruTile } from '@/features/moru';
import { CHROME_DOOR_ON_BAR, ChromeGroup } from '@/shared/ui/controls/chrome-group';
import { useTalkTold } from '@/widgets/agent-talk-panel';

/** Off, he leaves his door where he stood on the title bar. */
export function TileOnTheBar({ onPress }: { onPress: () => void }) {
  const t = useTranslations('moru');
  const { facts, wasMoruSentOff } = useTalkTold();
  return (
    <div className="absolute top-0 right-6 z-30 flex h-[var(--app-title-bar-height)] items-center">
      <ChromeGroup aria-label={t('label')} className={CHROME_DOOR_ON_BAR}>
        <MoruTile facts={facts} isTalkOpen={false} takesFocus={wasMoruSentOff} onPress={onPress} />
      </ChromeGroup>
    </div>
  );
}
