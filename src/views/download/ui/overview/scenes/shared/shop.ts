/** What the invented shop's tasks run and touch, beside what /download's window already names. */
export const STOCK_COMMAND = 'rg -n stock src';
export const PHONE_COMMAND = 'pnpm vitest run src/orders';
export const REFUND_BRANCH = 'refund-mail';
/** The refund task's first look around, the file it writes and the test it runs instead of the mail. */
export const REFUND_SEARCH = 'rg -n orderNo src';
export const REFUND_FILE = 'src/mail/refund.mjs';
export const REFUND_TEST = 'pnpm vitest run src/mail';
export const MAIL_COMMAND = ['node scripts/send-mail.mjs refund', '--to test@shop.example'] as const;
export const MAIL_SCRIPT = 'node scripts/send-mail.mjs';
