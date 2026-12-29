import { useEffect, useRef } from "react";

import { useCommitName } from "../../../model/use-commit-name";
import { CommitNameFields } from "../../form/CommitNameFields";

/** The commit's name and email, asked for in the window whose merge waits for them. */
export function MergeName({ vaultPath, onSet, onCancel }: { vaultPath: string; onSet: () => void; onCancel: () => void }) {
  const name = useCommitName(vaultPath, undefined);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.querySelector("input")?.focus(), []);
  return (
    <div ref={root} className="mt-4">
      <CommitNameFields name={name} isAsked={false} onCancel={onCancel} onSet={onSet} />
    </div>
  );
}
