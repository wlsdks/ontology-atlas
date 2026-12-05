import { Eye, FileText, MessageSquare } from 'lucide-react';

/**
 * The organization folder's three basis marks, as Organization and Deliverables draw them: a page
 * for written, a speech mark for said, an eye for seen.
 */
export const BASIS_ICON = { written: FileText, said: MessageSquare, seen: Eye } as const;
