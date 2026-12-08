import { useLibraryRounds } from '@/views/library';
import { AutomationsPage, OrganizationAutomationsPage, type AutomationsSearch } from '@/views/automations';
import { useOrganizationFolderOpen } from '@/views/organization';

/**
 * An organization folder has no code and no ontology for the codebase folder's checks to read: it
 * gets its own screen of block automations. Every other folder, and one still opening, keeps the
 * codebase screen.
 */
export function AutomationsWorkspace({ search }: { search: AutomationsSearch }) {
  const open = useOrganizationFolderOpen();
  if (open === 'organization') return <OrganizationAutomationsPage />;
  return <CodebaseAutomations search={search} />;
}

function CodebaseAutomations({ search }: { search: AutomationsSearch }) {
  return <AutomationsPage search={search} runner={useLibraryRounds()} />;
}
