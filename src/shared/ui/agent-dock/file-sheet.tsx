import { pathName } from '@/shared/lib/path-name';

import { TypedSheet, type TypedSheetProps } from './typed-sheet';

export interface FileSheetProps extends Pick<TypedSheetProps, 'id' | 'open' | 'label' | 'foot' | 'active' | 'onPick'> {
  /** From the folder the agent works in; a folder ends with `/`. */
  names: readonly string[];
}

/** The files and folders that fit what is typed after an `@`. */
export function FileSheet({ names, ...sheet }: FileSheetProps) {
  const rows = names.map((path) => {
    const { folder, name } = pathName(path);
    return {
      name: path,
      words: (
        <>
          <span title={path} className="max-w-3/5 shrink-0 truncate font-mono text-code text-[color:var(--color-text-primary)]">{name}</span>
          {/* Cut from its front, since its end tells two files of one name apart. */}
          {folder ? <span title={path} className="min-w-0 truncate font-mono text-code font-normal text-[color:var(--color-text-tertiary)] [direction:rtl]"><bdi dir="ltr">{folder}</bdi></span> : null}
        </>
      ),
    };
  });
  return <TypedSheet {...sheet} testId="talk-files" rows={rows} />;
}
