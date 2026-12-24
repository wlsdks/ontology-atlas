import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resumeUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import type { Project } from '@/entities/project';
import { VaultConflictError } from '@/entities/vault-session';
import koMessages from '../../../../messages/ko.json';
import { ProjectQuickEditPanel } from './ProjectQuickEditPanel';

const patchProject = vi.fn();
const showToast = vi.fn();

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

const folder = vi.hoisted(() => ({ disk: 'owner: 이전' }));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session')>()),
  projectNoteOfManifest: () => ({ doc: { slug: 'projects/demo-project' } }),
  useVaultSessionIdentityScope: () => 'local:shop',
  useArrivingVaultIdentityScope: () => null,
  useLocalVault: () => ({
    manifest: null,
    handle: null,
    fileHandles: new Map([['projects/demo-project', { getFile: async () => new File([folder.disk], 'demo-project.md') }]]),
    saveDoc: async (_slug: string, text: string) => void (folder.disk = text),
  }),
}));

vi.mock('@/features/project-data-source', () => ({
  useProjectMutations: () => ({ patchProject }),
}));

vi.mock('@/shared/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/ui')>()),
  useToast: () => ({ show: showToast, dismiss: vi.fn() }),
}));

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    slug: 'demo-project',
    name: '데모 프로젝트',
    category: 'service',
    status: 'active',
    description: '테스트용 프로젝트 설명입니다.',
    tags: [],
    stack: [],
    links: [],
    dependencies: [],
    screenshots: [],
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function renderPanel() {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <ProjectQuickEditPanel project={makeProject()} />
    </IntlProvider>,
  );
}

describe('ProjectQuickEditPanel modal contract', () => {
  beforeEach(() => {
    patchProject.mockReset();
    showToast.mockReset();
    folder.disk = 'owner: 이전';
    document.body.removeAttribute('style');
  });

  it('moves focus inside, traps Tab, closes with Escape, restores focus, and keeps the draft', async () => {
    renderPanel();
    const trigger = screen.getByTestId('public-quick-edit-toggle');
    expect(document.activeElement).not.toBe(trigger);
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: '프로젝트 정보 수정' });
    const close = within(dialog).getByRole('button', { name: '정보 수정 닫기' });
    const name = within(dialog).getByTestId('public-quick-edit-name');
    const tags = within(dialog).getByTestId('public-quick-edit-tags');

    expect(document.activeElement).toBe(close);
    expect(document.body.style.overflow).toBe('hidden');
    expect(dialog).toHaveAttribute('tabindex', '-1');

    tags.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(tags);

    fireEvent.change(name, { target: { value: '수정 중인 이름' } });
    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(document.body.style.overflow).toBe('');
    expect(patchProject).not.toHaveBeenCalled();

    fireEvent.click(trigger);
    await screen.findByRole('dialog', { name: '프로젝트 정보 수정' });
    expect(screen.getByTestId('public-quick-edit-name')).toHaveValue('수정 중인 이름');
  });

  it('says on the page that half-written words wait, and brings them back from there or from staying', async () => {
    renderPanel();
    fireEvent.click(screen.getByTestId('public-quick-edit-toggle'));
    expect(screen.queryByTestId('project-quick-edit-kept')).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId('public-quick-edit-owner'), { target: { value: '결제팀' } });
    fireEvent.keyDown(window, { key: 'Escape' });

    const kept = await screen.findByTestId('project-quick-edit-kept');
    expect(kept).toHaveTextContent('담당');
    fireEvent.click(within(kept).getByRole('button', { name: '계속 편집' }));
    expect(screen.getByTestId('public-quick-edit-owner')).toHaveValue('결제팀');
    fireEvent.keyDown(window, { key: 'Escape' });

    await screen.findByTestId('project-quick-edit-kept');
    act(() => resumeUnsavedText());
    expect(await screen.findByRole('dialog', { name: '프로젝트 정보 수정' })).toBeInTheDocument();
  });

  /** Saves an owner through the drawer and presses the Undo its notice offers. */
  async function saveOwnerAndUndo() {
    renderPanel();
    fireEvent.click(screen.getByTestId('public-quick-edit-toggle'));
    fireEvent.change(screen.getByTestId('public-quick-edit-owner'), { target: { value: '결제팀' } });
    fireEvent.click(screen.getByTestId('public-quick-edit-apply'));
    await waitFor(() => expect(showToast).toHaveBeenCalled());
    const [message, tone, action] = showToast.mock.calls[0];
    expect([message, tone, action.label]).toEqual(['저장했어요: 담당', 'success', '되돌리기']);
    expect(screen.queryByTestId('project-quick-edit-kept')).not.toBeInTheDocument();
    showToast.mockClear();
    action.onClick();
    await waitFor(() => expect(showToast).toHaveBeenCalled());
  }

  it('closes on a save, and its Undo puts the text from before back', async () => {
    patchProject.mockImplementation(async () => (folder.disk = 'owner: 결제팀'));
    await saveOwnerAndUndo();
    expect(folder.disk).toBe('owner: 이전');
    expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining('되돌렸어요'), 'info', undefined, { offer: expect.stringMatching(/^document:/) });
  });

  it('stays open with what was typed while the save was still answering', async () => {
    let answer = (_text: string) => {};
    patchProject.mockImplementation(() => new Promise<string>((resolve) => { answer = resolve; }));
    renderPanel();
    fireEvent.click(screen.getByTestId('public-quick-edit-toggle'));
    fireEvent.change(screen.getByTestId('public-quick-edit-owner'), { target: { value: 'Payments' } });
    fireEvent.click(screen.getByTestId('public-quick-edit-apply'));
    await waitFor(() => expect(patchProject).toHaveBeenCalled());
    fireEvent.change(screen.getByTestId('public-quick-edit-owner'), { target: { value: 'Payments and refunds' } });
    answer('owner: Payments');
    await waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(screen.getByTestId('public-quick-edit-owner')).toHaveValue('Payments and refunds');
    expect(screen.getByTestId('public-quick-edit-apply')).toBeEnabled();
  });

  it("never undoes over an agent's edit that landed while the save was still answering", async () => {
    patchProject.mockImplementation(async () => {
      folder.disk = 'owner: 결제팀\nan agent wrote this';
      return 'owner: 결제팀';
    });
    await saveOwnerAndUndo();
    expect(folder.disk).toBe('owner: 결제팀\nan agent wrote this');
    expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining('되돌리지 않았어요'), 'error', undefined, { offer: expect.stringMatching(/^document:/) });
  });

  it("writes only the typed field, leaving one an agent changed meanwhile as the agent wrote it", async () => {
    patchProject.mockResolvedValue('');
    const panel = (project: Project) => <IntlProvider locale="ko" messages={koMessages}><ProjectQuickEditPanel project={project} /></IntlProvider>;
    const { rerender } = render(panel(makeProject()));
    fireEvent.click(screen.getByTestId('public-quick-edit-toggle'));
    fireEvent.change(screen.getByTestId('public-quick-edit-owner'), { target: { value: '결제팀' } });
    rerender(panel(makeProject({ name: '밖에서 바꾼 이름' })));
    expect(screen.getByTestId('public-quick-edit-name')).toHaveValue('밖에서 바꾼 이름');
    fireEvent.click(screen.getByTestId('public-quick-edit-apply'));
    await waitFor(() => expect(patchProject).toHaveBeenCalled());
    const patch = patchProject.mock.calls[0]!.find((part: unknown) => typeof part === 'object') as Record<string, unknown>;
    expect(patch).toMatchObject({ owner: '결제팀' });
    expect(patch.name ?? '밖에서 바꾼 이름').toBe('밖에서 바꾼 이름');
  });

  it('asks which text to keep when the typed field changed in the file', async () => {
    patchProject.mockResolvedValue('');
    const panel = (project: Project) => <IntlProvider locale="ko" messages={koMessages}><ProjectQuickEditPanel project={project} /></IntlProvider>;
    const { rerender } = render(panel(makeProject()));
    fireEvent.click(screen.getByTestId('public-quick-edit-toggle'));
    fireEvent.change(screen.getByTestId('public-quick-edit-owner'), { target: { value: '결제팀' } });
    rerender(panel(makeProject({ owner: '정산팀' })));
    const { conflictTakeFile, conflictKeepMine, conflictBackToMine } = koMessages.vaultWidgets.editor;
    expect(screen.getByTestId('public-quick-edit-apply')).toHaveTextContent(conflictKeepMine);
    fireEvent.click(screen.getByRole('button', { name: conflictTakeFile }));
    expect(screen.getByTestId('public-quick-edit-owner')).toHaveValue('정산팀');
    fireEvent.click(screen.getByRole('button', { name: conflictBackToMine }));
    expect(screen.getByTestId('public-quick-edit-owner')).toHaveValue('결제팀');
    expect(patchProject).not.toHaveBeenCalled();
  });

  it.each([
    ['a known reason', new Error('Permission denied (os error 13)'), '접근'],
    ['another edit first', new VaultConflictError('projects/demo-project', 1, 2), '먼저 바뀌어서'],
    ['no reason it knows', new Error('strange'), '다시 저장해 보고'],
  ])('says why a save failed on %s, what to do, and that the words are still there', async (_what, failure, said) => {
    patchProject.mockRejectedValue(failure);
    renderPanel();
    fireEvent.click(screen.getByTestId('public-quick-edit-toggle'));
    fireEvent.change(screen.getByTestId('public-quick-edit-owner'), { target: { value: '결제팀' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(said);
    expect(alert).toHaveTextContent('그대로 있');
    expect(screen.getByTestId('public-quick-edit-owner')).toHaveValue('결제팀');
  });

  it('follows a refreshed project while untouched, keeps typed edits on the same project, and re-seeds for another', () => {
    const panel = (project: Project) => (
      <IntlProvider locale="ko" messages={koMessages}>
        <ProjectQuickEditPanel project={project} />
      </IntlProvider>
    );
    const { rerender } = render(panel(makeProject()));
    fireEvent.click(screen.getByTestId('public-quick-edit-toggle'));
    const name = () => screen.getByTestId('public-quick-edit-name');

    rerender(panel(makeProject({ name: '새로 읽은 이름' })));
    expect(name()).toHaveValue('새로 읽은 이름');

    fireEvent.change(name(), { target: { value: '수정 중인 이름' } });
    rerender(panel(makeProject({ name: '다시 읽은 이름' })));
    expect(name()).toHaveValue('수정 중인 이름');

    rerender(panel(makeProject({ slug: 'other-project', name: '다른 프로젝트' })));
    expect(name()).toHaveValue('다른 프로젝트');
  });
});
