import { useState } from 'react';

import { MacHandAsk, type HandAnswer, type HandAsk } from '@/features/mac-hand';
import { Surface } from '@/shared/ui';

/** Where the hand asks, over the message box; an answered question stays in sight while it leaves. */
export function MacHandAskSlot({ ask, asksEachAct, onAnswered }: { ask: HandAsk | null; asksEachAct: boolean; onAnswered: (ask: HandAsk, answer: HandAnswer, sends: boolean) => void }) {
  const [shown, setShown] = useState(ask);
  if (ask !== null && ask !== shown) setShown(ask);
  return (
    <Surface open={ask !== null} origin="bottom center" motion="overlay" className="flex max-h-[70%] min-h-0 shrink flex-col">
      {shown ? <MacHandAsk key={shown.id} ask={shown} asksEachAct={asksEachAct} onAnswered={(answer, sends) => onAnswered(shown, answer, sends)} /> : null}
    </Surface>
  );
}
