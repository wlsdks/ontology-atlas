/** The one conversation the organization folder's screens share, by its folder and tool. */
export function organizationKeepKey(vaultRoot: string, runtimeId: string): string {
  return `organization:${vaultRoot}:${runtimeId}`;
}
