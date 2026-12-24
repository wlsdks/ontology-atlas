import { lazy } from 'react';

/** The panel's own chunk: the app's layout holds this slice's keeper and must not load the panel with it. */
export const VaultAgentPanel = lazy(() => import('./VaultAgentPanel').then((module) => ({ default: module.VaultAgentPanel })));
