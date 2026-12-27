/**
 * Bridge over `src-tauri/crates/agent-setup/src/connectors/secrets.rs`. A token only travels down: no command returns a
 * stored value (a Rust source test pins it). Rust reads the reference in the
 * folder's file and gives the agent the value, so the WebView never holds the token. Without Tauri every
 * wrapper returns `null`.
 */
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/** Rust `ConnectorSecretStatus` (serde camelCase). */
export interface ConnectorSecretStatus {
  secretRef: string;
  stored: boolean;
  /** Last four characters, only when present. The whole value arrives by no path. */
  last4: string | null;
}

export { connectorSecretRef } from './connector-record';

export async function connectorSecretSet(
  secretRef: string,
  secret: string,
): Promise<ConnectorSecretStatus | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const status = await invoke<ConnectorSecretStatus>('connector_secret_set', {
    secretRef,
    secret,
  });
  notifyConnectorSecretChange(secretRef);
  return status;
}

/** Read before a connector is switched on, or an empty reference surfaces as a session that will not open. */
export async function connectorSecretStatus(
  secretRef: string,
): Promise<ConnectorSecretStatus | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return invoke<ConnectorSecretStatus>('connector_secret_status', { secretRef });
}

/**
 * Delete one, with `only` as long as it is that token: another one stays and is told as `stored`.
 * Absence counts as success; a delete that failed throws, and must be shown.
 */
export async function connectorSecretDelete(
  secretRef: string,
  only?: string,
): Promise<ConnectorSecretStatus | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  const status = await invoke<ConnectorSecretStatus>('connector_secret_delete', { secretRef, ...(only === undefined ? {} : { only }) });
  notifyConnectorSecretChange(secretRef);
  return status;
}

/** Same pattern as `tauri-secrets.ts`: only which entry changed, and when, is shared. */
const CONNECTOR_SECRET_CHANGE_EVENT = 'ontology-atlas:connector-secret-change';

function notifyConnectorSecretChange(secretRef: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<string>(CONNECTOR_SECRET_CHANGE_EVENT, { detail: secretRef }));
}

export function subscribeConnectorSecretChange(handler: (secretRef: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const tell = (event: Event) => handler((event as CustomEvent<string>).detail);
  window.addEventListener(CONNECTOR_SECRET_CHANGE_EVENT, tell);
  return () => window.removeEventListener(CONNECTOR_SECRET_CHANGE_EVENT, tell);
}
