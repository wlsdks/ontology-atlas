import { useState } from "react";

import { isWikiShape } from "@/shared/config/destinations";
import type { FolderShape } from "@/shared/lib/open-vault/open-vault-protocol";

/**
 * The shape the rail is drawn from. A folder opened with nothing in it keeps the rail it opened with
 * when documents arrive, since tiles must not leave under the person adding them; the folder has the
 * wiki rail the next time it opens. A map or an organization is what the person asked for, so its
 * rail comes at once.
 */
export function useSteadyFolderShape(folder: string | null, shape: FolderShape | null, isRead: boolean): FolderShape | null {
  const [opened, setOpened] = useState<{ folder: string | null; emptyShape: FolderShape | null }>({ folder: null, emptyShape: null });
  if (isRead && opened.folder !== folder) {
    const isEmpty = shape !== null && !shape.map && !shape.organization && !isWikiShape(shape);
    setOpened({ folder, emptyShape: isEmpty ? shape : null });
  }
  return shape && opened.emptyShape && opened.folder === folder && isWikiShape(shape) ? opened.emptyShape : shape;
}
