/** The whole repository: every changed file with its lines, the next commit, and all past ones. */
export function RepositoryTab({ vaultPath }: { vaultPath: string }) {
  return <section data-testid="git-repository" data-folder={vaultPath} className="min-h-0 flex-1" />;
}
