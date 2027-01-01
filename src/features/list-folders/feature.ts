import type { Feature } from '@/shared/lib/features/feature';

import { useFolders } from './ui/use-folders';

/** The folders a person sorts the projects of the list into. */
export const feature: Feature<'listFolders'> = { id: 'listFolders', list: { useBoxes: useFolders } };
