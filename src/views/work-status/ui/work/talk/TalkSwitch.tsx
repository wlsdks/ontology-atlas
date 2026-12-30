import { useTranslations } from 'use-intl';

import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import type { TalkPlace } from '../../../model/talk/talk-place';

const KEY = '⌘J';
/** A terminal's program has Control+J, so the app's own key has Shift beside it. */
const KEY_ON_LINUX = 'Ctrl+Shift+J';

/** Whether the conversation or its terminal stands in the middle. Neither press sends or ends anything. */
export function TalkSwitch({ place, isLocked, onChoose }: { place: TalkPlace; isLocked: boolean; onChoose: (place: TalkPlace) => void }) {
  const t = useTranslations('workStatus.conversation.view');
  const key = isApplePlatform() ? KEY : KEY_ON_LINUX;
  return (
    <span data-talk-switch className="contents">
      <SegmentedControl
        size="md"
        ariaLabel={`${t('talk')}, ${t('terminal')}`}
        testId="talk-switch"
        className="flex-none whitespace-nowrap"
        value={place}
        busy={isLocked}
        onChange={onChoose}
        options={[
          { value: 'talk', label: t('talk'), title: key, testId: 'talk-switch-talk' },
          { value: 'terminal', label: t('terminal'), title: `${t('terminalHint')} ${key}`, testId: 'talk-switch-terminal' },
        ]}
      />
    </span>
  );
}
