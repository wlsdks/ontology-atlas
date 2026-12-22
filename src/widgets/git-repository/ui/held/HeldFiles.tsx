import { useId } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useFormatter, useTranslations } from "use-intl";

import type { GitHeldAct, GitHeldFile } from "@/shared/lib/git/repository/discard";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { RowDisclosure } from "@/shared/ui/controls/row-disclosure";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { nameOf } from "../../lib/file-names";
import { partsThatDiffer } from "../../lib/folder-forms";
import type { FileSaid } from "../../model/file-acts";
import { SentencePress } from "../form/FormSentence";
import { FileSentence, type FileSentencePresses } from "../pane/FileSentence";
import { HeldName } from "./HeldName";

const AT = { discard: "held.discardedAt", abort: "held.abortedAt", side: "held.sideAt" } as const;
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** The files that can be put back until Atlas closes: one line, and on a press each file under the act that took it. */
export function HeldFiles({ vaultPath, acts, said, room, presses, onPutBack, className }: {
  vaultPath: string;
  acts: readonly GitHeldAct[];
  said: FileSaid | null;
  room: number;
  presses: FileSentencePresses;
  onPutBack: (act: GitHeldAct, file: GitHeldFile) => void;
  className?: string;
}) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const id = useId();
  const [isOpen, setOpen] = useArrivalMemory(`${vaultPath}:git-held-open`, false);
  const files = acts.flatMap((act) => act.files);
  if (files.length === 0) return null;
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  const today = new Date().toDateString();
  const time = (atMs: number) => {
    const at = new Date(atMs);
    return format.dateTime(at, { hour: "numeric", minute: "2-digit", ...(at.toDateString() === today ? {} : { month: "long", day: "numeric" }) });
  };
  const keptParts = (file: GitHeldFile) =>
    partsThatDiffer(
      folderOf(file.path),
      files.filter((other) => other.path !== file.path && nameOf(other.path) === nameOf(file.path)).map((other) => folderOf(other.path)),
    );
  return (
    <section data-testid="git-held" className={className}>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => setOpen(!isOpen)}
        className="flex h-7 w-full items-center gap-3 rounded-chip text-left text-body text-[color:var(--color-text-secondary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] @max-[1036px]/git:gap-2.5"
      >
        <span aria-hidden className="flex w-4 shrink-0 justify-center">
          <Chevron size={ICON_SIZE.sm} />
        </span>
        {t("held.count", { count: files.length })}
      </button>
      <RowDisclosure open={isOpen} id={id} className="pl-7 @max-[1036px]/git:pl-6.5">
        <p className="text-body text-[color:var(--color-text-tertiary)]">{t("held.kept")}</p>
        {acts.map((act) => (
          <section key={act.putBack} aria-labelledby={`${id}-${act.putBack}`}>
            <h3 id={`${id}-${act.putBack}`} className="mt-2.5 flex h-6 items-center text-label text-[color:var(--color-text-secondary)]">
              {t(AT[act.act], { time: time(act.takenAt) })}
            </h3>
            <ul>
              {act.files.map((file) => (
                <li key={file.putBack}>
                  <div className="flex h-7 items-center gap-3">
                    <HeldName path={file.path} kept={keptParts(file)} room={room} />
                    <span className="shrink-0">
                      <SentencePress
                        data-held-press=""
                        aria-label={`${t(file.wasDeleted ? "held.deleteAgain" : "discard.putBack")} ${nameOf(file.path)}`}
                        onClick={() => onPutBack(act, file)}
                      >
                        {t(file.wasDeleted ? "held.deleteAgain" : "discard.putBack")}
                      </SentencePress>
                    </span>
                  </div>
                  {said?.from === file.putBack ? (
                    <div role="alert" className="pt-0.5 pb-1.5">
                      <FileSentence vaultPath={vaultPath} said={said} presses={presses} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </RowDisclosure>
    </section>
  );
}
