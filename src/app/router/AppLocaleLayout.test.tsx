import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

import { AppLocaleLayout } from './AppLocaleLayout';

/** The shell alone: what surrounds and stands beside it draws nothing here. */
const shell = vi.hoisted(() => ({ through: ({ children }: { children?: ReactNode }) => children, nothing: () => null }));
vi.mock('@tanstack/react-router', async (original) => ({ ...await original<object>(), Outlet: () => <p>any screen</p> }));
vi.mock('@/i18n/workbench-catalog', () => ({ useWorkbenchMessages: () => ({ nav: { notificationsAriaLabel: 'n', notificationCloseAriaLabel: 'c' } }) }));
vi.mock('@/app-providers/providers/AppAddressFaces', () => ({ AppAddressFaces: shell.through }));
vi.mock('@/app-providers/providers/AppShell', () => ({ AppShell: shell.through }));
vi.mock('@/app-providers/providers/MotionProvider', () => ({ MotionProvider: shell.through }));
vi.mock('@/entities/vault-session', () => ({ LocalVaultProvider: shell.through }));
vi.mock('@/features/taxonomy', () => ({ TaxonomyProvider: shell.through }));
vi.mock('@/features/vault-ontology', () => ({ OntologyLiveBaselineInit: shell.nothing }));
vi.mock('@/views/app-only', () => ({ AppOnlyPage: shell.nothing }));
vi.mock('@/widgets/vault-agent-panel', () => ({ VaultAgentConversationKeeper: shell.nothing }));
vi.mock('./BackClosesLayer', () => ({ BackClosesLayer: shell.nothing }));
vi.mock('./BootFrameRemover', () => ({ BootFrameRemover: shell.nothing }));
vi.mock('./LeaveQuestion', () => ({ LeaveQuestion: shell.nothing }));
vi.mock('./LocaleDocumentChrome', () => ({ LocaleDocumentChrome: shell.nothing }));
vi.mock('@/widgets/acp-chat-panel', () => ({ AcpChatPanelKeeper: () => <p>keeps chats</p>, LeftBehindChats: () => <p>looks back</p> }));

it('keeps the chats, and looks back for those the app went on with, whatever screen opens', () => {
  render(<AppLocaleLayout locale="en" />);
  expect(screen.getByText('any screen')).toBeInTheDocument();
  expect(screen.getByText('keeps chats')).toBeInTheDocument();
  expect(screen.getByText('looks back')).toBeInTheDocument();
});
