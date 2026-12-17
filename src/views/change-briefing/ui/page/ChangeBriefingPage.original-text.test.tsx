import { openMixed, press, readDescriptions, rewriteFirstPull } from '@/tests/helpers/change-briefing-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const title = 'Keep map navigation readable';
const body = [
  '## Changes',
  'Changes: keep return controls visible. See [the rationale][reason].',
  '- Keep the chosen map.\n- Return to the same claim.',
  '```ts\nconst first = 1;\n\nconst second = 2;\n```',
  '| Source | Status |\n| --- | --- |\n| Original | Kept |',
  '![Map comparison](https://example.invalid/private-image.png)',
  '<script>window.__untrustedOriginal = true</script>',
  '[Local file](file:///etc/passwd) and [Unsafe action](javascript:alert%281%29).',
  '[Contact author](mailto:author@example.invalid)',
  ...Array.from({ length: 60 }, (_, index) => `Earlier author note ${index}.`),
  'Why: panels hid navigation.',
  '[reason]: https://example.invalid/rationale',
].join('\n\n');

async function openSources(text = body, descriptionTitle = title) {
  const page = await openMixed();
  rewriteFirstPull(page, text, descriptionTitle);
  await readDescriptions();
  press(screen.getByTestId('briefing-originals'));
  return page;
}

async function citeReason() {
  press(screen.getByTestId('briefing-summary-mode'));
  press(await screen.findByRole('button', { name: 'Create summary' }));
  press(await screen.findByRole('button', { name: 'Create period summary' }));
  const citations = await within(await screen.findByTestId('briefing-theme')).findAllByRole('button', { name: `Read source ${title}` });
  press(citations[1]);
  return { citation: citations[1], original: await screen.findByTestId('briefing-original') };
}

describe('Changes page original text', () => {
  it('reads PR Markdown as one document without embedded content and keeps the exact text', async () => {
    const page = await openSources();
    press(await screen.findByRole('button', { name: new RegExp(title) }));
    const original = await screen.findByTestId('briefing-original');
    expect(within(original).getByRole('heading', { name: 'Changes' })).toBeVisible();
    expect(within(original).getAllByText(title, { exact: true })).toHaveLength(1);
    expect([...original.querySelectorAll('li')].map(item => item.textContent)).toEqual(['Keep the chosen map.', 'Return to the same claim.']);
    expect(original.querySelector('pre code')?.textContent).toBe('const first = 1;\n\nconst second = 2;\n');
    expect(within(original).getByRole('link', { name: 'the rationale' })).toHaveAttribute('href', 'https://example.invalid/rationale');
    expect(within(original).getAllByRole('table')).toHaveLength(1);
    expect(original.querySelectorAll('img,script,iframe')).toHaveLength(0);
    for (const name of ['Local file', 'Unsafe action', 'Contact author']) expect(within(original).queryByRole('link', { name })).toBeNull();
    expect('__untrustedOriginal' in window).toBe(false);
    press(within(original).getByRole('button', { name: 'View raw text' }));
    expect(within(original).getByTestId('briefing-source-text').textContent).toBe(`${title}\n\n${body}`);
    press(within(original).getByRole('button', { name: 'View formatted' }));
    expect(within(original).getByRole('heading', { name: 'Changes' })).toBeVisible();
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
  });

  it('opens a late cited passage and returns to the exact summary claim', async () => {
    await openSources();
    const { citation, original } = await citeReason();
    const selected = [...original.querySelectorAll('[data-source-passage]')].find(passage => passage.textContent?.includes('Why: panels hid navigation.'));
    expect(selected).toBeDefined();
    const backs = within(original).getAllByRole('button', { name: 'Back to summary' });
    press(backs.at(-1)!);
    await waitFor(() => expect(citation).toHaveFocus());
  });

  it('keeps a cited passage inside a multi-paragraph code fence attached to the whole block, across a route away', async () => {
    const text = body.replace('Why: panels hid navigation.', '```text\nWhy: panels hid navigation.\n\n한글 + emoji 🧭 stay in the same fence.\n```');
    const page = await openSources(text);
    const { original } = await citeReason();
    expect(original.querySelector('pre[data-source-selected="true"]')?.textContent).toBe('Why: panels hid navigation.\n\n한글 + emoji 🧭 stay in the same fence.\n');
    press(within(original).getByRole('button', { name: 'View raw text' }));
    expect(within(original).getByTestId('briefing-source-text').textContent).toBe(`${title}\n\n${text}`);
    await page.leaveAndReturn();
    const back = await screen.findByTestId('briefing-source-text');
    expect(back.textContent).toBe(`${title}\n\n${text}`);
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1);
  });

  it('keeps an explicit formatted citation view through period and route returns', async () => {
    const text = body.replace('Why: panels hid navigation.', '[unused]: https://example.invalid/definition "Why: panels hid navigation."');
    const page = await openSources(text);
    const { original } = await citeReason();
    expect(within(original).getByTestId('briefing-source-text')).toBeVisible();
    press(within(original).getByRole('button', { name: 'View formatted' }));
    expect(within(original).getByRole('heading', { name: 'Changes' })).toBeVisible();
    press(screen.getByRole('button', { name: 'Next period' }));
    press(screen.getByRole('button', { name: 'Previous period' }));
    expect(await screen.findByTestId('briefing-source-reading')).toBeVisible();
    await page.leaveAndReturn();
    expect(await screen.findByTestId('briefing-source-reading')).toBeVisible();
    press(within(screen.getByTestId('briefing-original')).getAllByRole('button', { name: 'Back to summary' })[0]);
    const citation = within(screen.getByTestId('briefing-theme')).getAllByRole('button', { name: `Read source ${title}` })[1];
    await waitFor(() => expect(citation).toHaveFocus());
    press(citation);
    expect(await screen.findByTestId('briefing-source-text')).toBeVisible();
    expect(screen.getByTestId('briefing-original').querySelector('[data-source-selected="true"]')).not.toBeNull();
  });
});
