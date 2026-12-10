import { createContext, useContext } from 'react';

/**
 * The plate's words, read by the host from the `previewStage` namespace and handed in, so this part
 * never reads the app's translations itself (`design-system-extraction-boundary`).
 */
export type PreviewCopy = (key: string, values?: Record<string, string | number>) => string;

export const PreviewCopyContext = createContext<PreviewCopy>(key => key);

/** The plate's words under `scope` (`harness`, `merge`, `workshop`). */
export function usePreviewCopy(scope: string): PreviewCopy {
  const copy = useContext(PreviewCopyContext);
  return (key, values) => copy(`${scope}.${key}`, values);
}
