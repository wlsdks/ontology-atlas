import { SentencePress } from "@/features/commit-author";
import { useHeldTextCopy } from "@/shared/lib/git/repository/use-held-text-copy";


export function CopyHeldText({ vaultPath, putBack }: { vaultPath: string; putBack: number }) {
  const { words, onCopy } = useHeldTextCopy(vaultPath, putBack);
  return <SentencePress onClick={onCopy}>{words}</SentencePress>;
}
