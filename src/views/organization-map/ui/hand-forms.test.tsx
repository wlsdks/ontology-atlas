import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { answerAskedClose, askedClose } from '@/shared/lib/navigation/unsaved-text';
import type { OrganizationMapDocument } from '@/widgets/organization-map';

import enMessages from '../../../../messages/en.json';
import { AddNodePopover } from './AddNodePopover';
import { RelationDialog } from './RelationDialog';

const intl = (children: ReactNode) => (
  <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
    {children}
  </IntlProvider>
);

const doc = (slug: string, type: OrganizationMapDocument['type'], title: string): OrganizationMapDocument => ({
  slug, type, title, x: 0, y: 0, home: null, notKnown: [], pastDue: false, degree: 0,
});
const LEAD = doc('organization/roles/lead', 'role', 'Claims team lead');
const AGENT = doc('organization/roles/agent', 'role', 'Claims agent');
const LEDGER = doc('organization/systems/ledger', 'system', 'Ledger');
const all = new Map([LEAD, AGENT, LEDGER].map((document) => [document.slug, document]));
const documentOf = (slug: string) => all.get(slug) ?? null;

afterEach(cleanup);

function relationForm(props: Partial<Parameters<typeof RelationDialog>[0]> = {}) {
  const onSubmit = vi.fn().mockResolvedValue(null);
  render(intl(
    <RelationDialog
      open
      from={LEAD}
      to={AGENT}
      options={[{ from: LEAD.slug, says: 'reports_to', to: AGENT.slug }, { from: AGENT.slug, says: 'reports_to', to: LEAD.slug }]}
      roles={[LEAD, AGENT]}
      today="2026-12-05"
      documentOf={documentOf}
      onSubmit={onSubmit}
      onClose={() => {}}
      onShowTaken={() => {}}
      {...props}
    />,
  ));
  return { onSubmit };
}

describe('the relation form', () => {
  it('asks before Escape, a press outside or Cancel drops a typed sentence, and closes at once with none', () => {
    const onClose = vi.fn();
    relationForm({ onClose });
    const cancel = screen.getByTestId('organization-map-relation-cancel');
    fireEvent.click(cancel);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByTestId('organization-map-relation-sentence'), { target: { value: 'She reports to the lead.' } });
    for (const leave of [() => fireEvent.click(cancel), () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })]) {
      leave();
      expect(askedClose()).not.toBeNull();
      expect(onClose).toHaveBeenCalledTimes(1);
      answerAskedClose(false);
    }
    fireEvent.click(cancel);
    answerAskedClose(true);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('offers relations as sentences both ways, and told or saw as the only ways of knowing', () => {
    relationForm();
    expect(screen.getAllByTestId('organization-map-relation-option').map((row) => row.textContent)).toEqual([
      'Claims team lead reports to Claims agent',
      'Claims agent reports to Claims team lead',
    ]);
    const basis = screen.getByTestId('organization-map-relation-basis');
    expect(basis.textContent).toContain('I was told');
    expect(basis.textContent).toContain('I saw it');
    expect(screen.queryByText(/written|on paper/iu)).toBeNull();
  });

  it('draws every relation and way of knowing as one of several to choose, the chosen one marked', () => {
    relationForm();
    const choices = [...screen.getAllByTestId('organization-map-relation-option'), screen.getByTestId('organization-map-relation-basis-said'), screen.getByTestId('organization-map-relation-basis-seen')];
    const filled = (row: HTMLElement) => row.querySelectorAll('.rounded-full').length === 2;
    for (const row of choices) {
      expect(row.getAttribute('role')).toBe('radio');
      expect(row.querySelector('.rounded-full')).not.toBeNull();
      fireEvent.click(row);
      expect(filled(row)).toBe(true);
      expect(row.getAttribute('aria-checked')).toBe('true');
    }
    expect(filled(choices[0]!)).toBe(false);
  });

  it('shows a lone relation as text, and offers only "I saw it" when the folder has no role', () => {
    relationForm({ to: LEDGER, options: [{ from: LEDGER.slug, says: 'owned_by', to: LEAD.slug }], roles: [] });
    expect(screen.queryAllByTestId('organization-map-relation-option')).toHaveLength(0);
    expect(screen.getByTestId('organization-map-relation-only').textContent).toBe('Ledger is owned by Claims team lead');
    expect(screen.queryByTestId('organization-map-relation-basis')).toBeNull();
    expect(screen.getByTestId('organization-map-relation-basis-only').textContent).toBe('I saw it');
    expect(screen.getByTestId('organization-map-relation-no-roles')).toBeTruthy();
  });

  it('keeps Add relation unavailable until a told relation names who told it, saying so beside it, then sends that role', () => {
    const { onSubmit } = relationForm();
    const save = screen.getByTestId('organization-map-relation-save');
    fireEvent.click(screen.getAllByTestId('organization-map-relation-option')[1]);
    fireEvent.click(screen.getByTestId('organization-map-relation-basis-said'));
    fireEvent.change(screen.getByTestId('organization-map-relation-sentence'), { target: { value: 'The agent said she reports to the lead.' } });
    expect(save).toHaveProperty('disabled', true);
    expect(screen.getByText('Choose who told you first.')).not.toBeNull();
    fireEvent.click(screen.getAllByTestId('organization-map-relation-role')[0]);
    expect(save).toHaveProperty('disabled', false);
    expect(screen.queryByTestId('hand-form-missing')).toBeNull();
    fireEvent.click(save);
    expect(onSubmit).toHaveBeenCalledWith({
      option: { from: AGENT.slug, says: 'reports_to', to: LEAD.slug },
      basis: 'said',
      by: LEAD.slug,
      when: '2026-12-05',
      sentence: 'The agent said she reports to the lead.',
    });
  });

  it('shows a refusal beside its field with what was typed kept, and an unknown one with its text under Details', async () => {
    const onSubmit = vi.fn().mockResolvedValueOnce({ sentence: 'sentence', field: 'sentence', code: null, taken: null })
      .mockResolvedValueOnce({ sentence: 'general', field: 'general', code: 'organization-hand-judged: claims[0] quote-not-found', taken: null });
    relationForm({ onSubmit, roles: [] , to: LEDGER, options: [{ from: LEDGER.slug, says: 'owned_by', to: LEAD.slug }] });
    const sentence = screen.getByTestId('organization-map-relation-sentence');
    fireEvent.change(sentence, { target: { value: 'I saw the lead own the ledger.' } });
    fireEvent.click(screen.getByTestId('organization-map-relation-save'));
    expect((await screen.findByTestId('organization-map-hand-refusal')).textContent).toBe('Write one sentence on one line, at most 200 characters.');
    expect(sentence).toHaveProperty('value', 'I saw the lead own the ledger.');
    fireEvent.click(screen.getByTestId('organization-map-relation-save'));
    await screen.findByText('This could not be saved, and nothing was written.');
    expect(screen.queryByText(/organization-hand-judged/u)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: enMessages.agentTalk.trouble.details, expanded: false }));
    expect(screen.getByTestId('failure-details').textContent).toContain('organization-hand-judged: claims[0] quote-not-found');
    // The sentence's refusal folds away under its field; the general one shows under the form.
    expect(screen.getAllByTestId('organization-map-hand-refusal').at(-1)!.textContent).toContain('This could not be saved, and nothing was written.');
  });
});

describe('the node form', () => {
  function nodeForm() {
    const onSubmit = vi.fn().mockResolvedValue(null);
    const onClose = vi.fn();
    render(intl(
      <div style={{ position: 'relative' }}>
        <AddNodePopover folder={null} at={{ x: 100, y: 100 }} defaultType="role" onSubmit={onSubmit} onClose={onClose} onShowTaken={() => {}} documentOf={documentOf} />
      </div>,
    ));
    return { onSubmit, onClose, title: screen.getByTestId('organization-map-add-node-title') };
  }

  it('writes nothing on Enter with a blank title, and the typed type and title on Enter after', () => {
    const { onSubmit, title } = nodeForm();
    fireEvent.change(title, { target: { value: '   ' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByTestId('organization-map-add-node-type').find((tile) => tile.dataset.type === 'system')!);
    fireEvent.change(title, { target: { value: ' Ledger ' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('system', 'Ledger');
  });

  it('starts on the type it is given, and Escape closes it without writing', () => {
    const { onSubmit, onClose, title } = nodeForm();
    expect(screen.getAllByTestId('organization-map-add-node-type').find((tile) => tile.getAttribute('aria-checked') === 'true')?.dataset.type).toBe('role');
    fireEvent.keyDown(title, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('names the document a taken title belongs to and offers to show it', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ sentence: 'titleTaken', field: 'title', code: null, taken: LEDGER.slug });
    const onShowTaken = vi.fn();
    render(intl(<AddNodePopover folder={null} at={null} defaultType="system" onSubmit={onSubmit} onClose={() => {}} onShowTaken={onShowTaken} documentOf={documentOf} />));
    const title = screen.getByTestId('organization-map-add-node-title');
    fireEvent.change(title, { target: { value: 'Ledger' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    expect((await screen.findByTestId('organization-map-hand-refusal')).textContent).toContain('A System named Ledger already exists.');
    fireEvent.click(screen.getByTestId('organization-map-hand-show-taken'));
    expect(onShowTaken).toHaveBeenCalledWith(LEDGER.slug);
  });

  it('keeps a half-typed name for the next opening, and lets it go once it is written', async () => {
    const form = () => intl(<AddNodePopover folder="/shop" at={null} defaultType="role" onSubmit={vi.fn().mockResolvedValue(null)} onClose={() => {}} onShowTaken={() => {}} documentOf={documentOf} />);
    const title = () => screen.getByTestId<HTMLInputElement>('organization-map-add-node-title');
    render(form());
    fireEvent.change(title(), { target: { value: 'Billing' } });
    cleanup();
    render(form());
    expect(title().value).toBe('Billing');
    fireEvent.keyDown(title(), { key: 'Enter' });
    await waitFor(() => expect(title().value).toBe(''));
  });

  it('keeps the kind chosen for a half-typed name, and writes that kind', async () => {
    const onSubmit = vi.fn().mockResolvedValue(null);
    const form = () => intl(<AddNodePopover folder="/shop-kind" at={null} defaultType="role" onSubmit={onSubmit} onClose={() => {}} onShowTaken={() => {}} documentOf={documentOf} />);
    const title = () => screen.getByTestId<HTMLInputElement>('organization-map-add-node-title');
    const unit = () => screen.getAllByTestId('organization-map-add-node-type').find((tile) => tile.dataset.type === 'unit')!;
    render(form());
    fireEvent.click(unit(), { detail: 1 });
    expect(document.activeElement).toBe(title());
    fireEvent.change(title(), { target: { value: 'Returns team' } });
    cleanup();
    render(form());
    expect(unit().getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(title(), { key: 'Enter' });
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('unit', 'Returns team'));
    await waitFor(() => expect(title().value).toBe(''));
    // With no name kept, the next opening is on the kind it was opened for.
    cleanup();
    render(form());
    expect(unit().getAttribute('aria-checked')).toBe('false');
  });

  it('says a locked file in the reader\'s words, with the system\'s own only under Details', async () => {
    const raw = 'could not write "organization/roles/x.md": Permission denied (os error 13)';
    const onSubmit = vi.fn().mockResolvedValue({ sentence: 'general', field: 'general', code: raw, taken: null });
    render(intl(<AddNodePopover folder={null} at={null} defaultType="role" onSubmit={onSubmit} onClose={() => {}} onShowTaken={() => {}} documentOf={documentOf} />));
    fireEvent.change(screen.getByTestId('organization-map-add-node-title'), { target: { value: 'Billing' } });
    fireEvent.click(screen.getByTestId('organization-map-add-node-save'));
    const said = await screen.findByTestId('organization-map-hand-refusal');
    expect(said.textContent).toContain('Access to this file or folder was refused.');
    expect(said.textContent).not.toContain('os error');
    fireEvent.click(screen.getByText('Details'));
    expect(screen.getByTestId('failure-details').textContent).toContain(raw);
  });
});
