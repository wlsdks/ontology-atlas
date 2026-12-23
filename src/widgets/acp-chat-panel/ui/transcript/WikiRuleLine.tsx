import { useTranslations } from 'use-intl';

import { useWikiWriteMode, writeWikiWriteMode } from '@/shared/lib/preferences/library-preferences';
import { controlClass } from '@/shared/ui/control-class';

/**
 * Why the pages under it were written without a question, once per request, with the press that
 * changes the folder's setting. It follows the setting, so it is also where a press is taken back.
 */
export function WikiRuleLine() {
  const t = useTranslations('acpChat.wikiRule');
  const asks = useWikiWriteMode() === 'ask';
  return (
    <p
      data-testid="acp-chat-wiki-rule"
      data-wiki-write-mode={asks ? 'ask' : 'auto'}
      className="mb-0.5 flex flex-wrap items-center gap-x-2 text-label leading-label text-[color:var(--color-text-tertiary)]"
    >
      <span role="status">{t(asks ? 'asks' : 'writes')}</span>
      <button
        type="button"
        data-testid="acp-chat-wiki-rule-change"
        onClick={() => writeWikiWriteMode(asks ? 'auto' : 'ask')}
        className={controlClass({
          shape: 'link',
          size: 'md',
          tone: 'secondary',
          hoverInk: 'strong',
          className: 'underline decoration-[color:var(--color-border-strong)] underline-offset-[3px]',
        })}
      >
        {t(asks ? 'writeAgain' : 'askFirst')}
      </button>
    </p>
  );
}
