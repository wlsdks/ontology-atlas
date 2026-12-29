import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { openTerminal, TerminalPane, type OpenTerminal } from '@/features/terminal';
import { terminalCursor, terminalCursorBlinks, type CursorShape } from '@/shared/lib/preferences/terminal-preferences';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import type { TerminalLink } from '@/shared/lib/terminal-host/terminal-link';

const inColour = (code: string) => (text: string) => `\x1b[${code}m${text}\x1b[0m`;
const [bold, red, green, yellow, blue, cyan, grey] = ['1', '31', '32', '33', '34', '36', '90'].map(inColour) as [Paint, Paint, Paint, Paint, Paint, Paint, Paint];
type Paint = ReturnType<typeof inColour>;
const HIDE_CURSOR = '\x1b[?25l';
/** The library draws its own cursor only once the terminal had the keyboard, which this one never gets. */
const CURSOR: Readonly<Record<CursorShape, string>> = { block: '\x1b[7m \x1b[0m', bar: '▏', underline: '\x1b[4m \x1b[0m' };
/** The library's own beat. */
const BLINK_MS = 600;

/** An agent's answer, the lines it changed and a test run: what a terminal here holds most of the day. */
function useSampleText(): string {
  const t = useTranslations('settingsGathered.terminal.sample');
  return useMemo(() => {
    const prompt = `${blue('shop')} ${yellow(t('branch'))} ${green('❯')} `;
    return HIDE_CURSOR + [
      `${prompt}claude -p "${t('ask')}"`,
      t('told'), t('waits'), t('throws'),
      '',
      `${prompt}git diff`,
      ...['diff --git a/src/checkout/retry.ts b/src/checkout/retry.ts', 'index 3f1c2aa..9d0e471 100644', '--- a/src/checkout/retry.ts', '+++ b/src/checkout/retry.ts'].map(bold),
      `${cyan('@@ -3,8 +3,9 @@')} import { charge } from './charge';`,
      ` /** ${t('doc')} */`,
      ' export async function pay(order: Order) {',
      ...['-  const receipt = await charge(order);', '-  if (!receipt.ok) {', '-    throw new PaymentError(order.id);'].map(red),
      ...['+  for (let tries = 1; tries <= 3; tries += 1) {', '+    const receipt = await charge(order);', '+    if (receipt.ok) return receipt;', `+    await wait(tries); // ${t('wait')}`].map(green),
      '   }',
      red('-  return receipt;'),
      green('+  throw new PaymentError(order.id);'),
      ' }',
      '',
      `${prompt}pnpm test checkout`,
      ` ${green('✓')} ${t('once')} ${grey('12ms')}`,
      ` ${green('✓')} ${t('second')} ${grey('18ms')}`,
      ` ${red('×')} ${t('third')} ${grey('31ms')}`,
      `   ${red('AssertionError: expected 4 to be 3')}`,
      `   ${cyan('❯ src/checkout/retry.test.ts:27:24')}`,
      '',
      `      Tests  ${red('1 failed')} ${grey('|')} ${green('2 passed')} ${grey('(3)')}`,
      '',
      `${prompt} `,
    ].join('\r\n');
  }, [t]);
}

/** A terminal no program runs in: it says `text` and a cursor after it, and takes nothing. */
function textLink(text: string): TerminalLink & { readonly drawCursor: (cursor: string) => void } {
  let say: (words: string) => void = () => undefined;
  return {
    write: () => Promise.resolve(),
    resize: () => undefined,
    awaitsLine: async () => false,
    drawn: () => undefined,
    listen(onSize, onBytes) {
      say = (words) => onBytes(new TextEncoder().encode(words));
      onSize(80, 30);
      say(text);
      return () => undefined;
    },
    // Over the cell the text ends with, wherever a new width has put it.
    drawCursor: (cursor) => say(`\b${cursor}`),
  };
}

type Opened = { readonly terminal: OpenTerminal; readonly drawCursor: (cursor: string) => void };

/** Open for as long as something draws it. */
function shownText(text: string) {
  let opened: Opened | null = null;
  return {
    read: () => opened,
    subscribe: () => {
      const link = textLink(text);
      const terminal = openTerminal(link);
      opened = { terminal, drawCursor: link.drawCursor };
      return () => {
        terminal.close();
        opened = null;
      };
    },
  };
}

function useCursorIn(opened: Opened | null): void {
  const [shape, blinks] = [terminalCursor.use(), terminalCursorBlinks.use()];
  useEffect(() => {
    if (!opened) return undefined;
    let isLit = true;
    let stop: CancelDelay = () => undefined;
    const draw = () => {
      opened.drawCursor(isLit ? CURSOR[shape] : ' ');
      isLit = !isLit;
      if (blinks) stop = pollAgain(draw, BLINK_MS);
    };
    draw();
    return () => stop();
  }, [opened, shape, blinks]);
}

function Shown({ text, name }: { text: string; name: string }) {
  const [shown] = useState(() => shownText(text));
  const opened = useSyncExternalStore(shown.subscribe, shown.read);
  useCursorIn(opened);
  return opened ? <TerminalPane terminal={opened.terminal} name={name} onLeave={() => undefined} /> : null;
}

/** The terminal itself over fixed words, in the look every terminal has now. Nothing in it can be pressed or typed. */
export function TerminalPreview({ name }: { name: string }) {
  const text = useSampleText();
  return <div inert data-testid="terminal-preview" className="flex min-h-0 flex-1 flex-col [--terminal-inset:24px]"><Shown key={text} text={text} name={name} /></div>;
}
