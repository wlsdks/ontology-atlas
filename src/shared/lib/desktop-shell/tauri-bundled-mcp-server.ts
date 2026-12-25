/**
 * The native bridge for connecting an agent, the counterpart of `src-tauri/crates/vault-agent/src/agent_setup.rs`. On the
 * web everything returns null or fails: a browser cannot know the absolute path of the folder it
 * opened, so no runnable agent config can be written and the UI degrades honestly.
 */
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

export interface BundledMcpServer {
  path: string | null;
  available: boolean;
  reason: string | null;
}

export async function readBundledMcpServer(): Promise<BundledMcpServer> {
  const invoke = nativeInvoke();
  if (!invoke) {
    /*
     * `reason` is `null` on the web: it carries a diagnosis shown verbatim, and a browser has nothing to
     * diagnose.
     */
    return { path: null, available: false, reason: null };
  }
  return invoke<BundledMcpServer>('mcp_bundled_server');
}
