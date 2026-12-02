import { useLibraryRounds } from '@/views/library';
import { AutomationsPage, type AutomationsSearch } from '@/views/automations';

export function AutomationsWorkspace({ search }: { search: AutomationsSearch }) {
  return <AutomationsPage search={search} runner={useLibraryRounds()} />;
}
