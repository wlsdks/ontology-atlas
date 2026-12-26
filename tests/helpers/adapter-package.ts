import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PINS = 'src-tauri/crates/agent-setup/src/launch/adapter_packages.rs';

/** The adapter package the app starts for this agent over ACP. */
export function adapterPackage(root: string, agentId: string): string | null {
  const pins = readFileSync(join(root, PINS), 'utf8');
  return new RegExp(`"${agentId}",\\s*"([^"]+)"`).exec(pins)?.[1] ?? null;
}
