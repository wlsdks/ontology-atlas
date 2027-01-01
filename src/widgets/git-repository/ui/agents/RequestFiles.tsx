import { useState } from "react";

import type { ChangedByRequest, FileOfRequest } from "@/shared/contract/agent-changes";
import { cn } from "@/shared/lib/cn";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { Disclosure } from "@/shared/ui";

import { useRequestFile } from "../../model/agents/use-request-file";
import { ShownLines } from "./ShownLines";
import { useAgentsWords } from "./use-agents-words";

/** So many files of a request stand open at once. */
const OPEN_AT_ONCE = 3;

/** What one request changed, file by file. */
export function RequestFiles({ vaultPath, request, requests, heading, opensFiles }: {
  vaultPath: string;
  request: ChangedByRequest;
  /** All of the repository. */
  requests: readonly ChangedByRequest[];
  /** Where it stands among others of its group. */
  heading: string | null;
  opensFiles: boolean;
}) {
  const words = useAgentsWords(requests);
  const { t } = words;
  const { files, unsure, alsoWritten, wasThere, notSeen, secretNames, fromGit } = request.notToldApart;
  return (
    <section data-testid="git-agent-request" className="pb-6">
      {heading === null ? null : <h3 className="pt-3 pb-1 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{heading}</h3>}
      <ul aria-label={t("files", { count: request.files.length })}>
        {request.files.map((file, at) => (
          <li key={file.path} data-path={file.path} className="border-t border-[color:var(--color-border-soft)] first:border-t-0">
            <OneFile vaultPath={vaultPath} request={request.id} file={file} opens={opensFiles && at < OPEN_AT_ONCE} />
          </li>
        ))}
      </ul>
      {files.length > 0 ? <Note>{t("sharedFiles", { count: files.length, names: namesOf(files) })}</Note> : null}
      {unsure.length > 0 ? <Note>{t("unsureFiles", { count: unsure.length, names: namesOf(unsure) })}</Note> : null}
      {requests.map((other) => {
        const same = alsoWritten.filter(({ by }) => by[0] === other.id).map(({ path }) => path);
        return same.length > 0 ? <Note key={other.id}>{t("alsoWrittenFiles", { count: same.length, names: namesOf(same), agent: words.agent(other.agent), when: words.askedAt(other) })}</Note> : null;
      })}
      {wasThere.length > 0 ? <Note>{t("wasThere", { count: wasThere.length, names: namesOf(wasThere) })}</Note> : null}
      {notSeen > 0 ? <Note>{t("notSeen", { count: notSeen })}</Note> : null}
      {secretNames > 0 ? <Note>{t("secretFiles", { count: secretNames })}</Note> : null}
      {fromGit > 0 ? <Note>{t("fromGit", { count: fromGit })}</Note> : null}
    </section>
  );
}

/** The first of them: the sentence has how many there are. */
const namesOf = (paths: readonly string[]) => paths.slice(0, 3).join(", ");

const Note = ({ children }: { children: string }) => <p className="pt-2 text-body text-pretty text-[color:var(--color-text-tertiary)]">{children}</p>;

function OneFile({ vaultPath, request, file, opens }: { vaultPath: string; request: string; file: FileOfRequest; opens: boolean }) {
  const { t } = useAgentsWords();
  const said = file.isTakenBack ? t("stands.takenBack") : !file.isKept ? t("notKept") : file.how === "changed" ? null : t(`how.${file.how}`);
  return (
    <Disclosure
      open={opens}
      className="py-1.5"
      summaryClassName="w-full"
      summary={
        <span className="flex min-w-0 items-baseline gap-3">
          <span className={cn("min-w-0 [overflow-wrap:anywhere]", file.isTakenBack && "text-[color:var(--color-text-tertiary)]")}>{file.path}</span>
          {said === null ? null : <span className="shrink-0 text-label text-[color:var(--color-text-tertiary)]">{said}</span>}
        </span>
      }
    >
      <FileLines vaultPath={vaultPath} request={request} path={file.path} />
    </Disclosure>
  );
}

function FileLines({ vaultPath, request, path }: { vaultPath: string; request: string; path: string }) {
  const { t } = useAgentsWords();
  const [once] = useState({ request, path });
  const answer = useRequestFile(vaultPath, once.request, once.path);
  const isLate = useDelayedVisible(answer === null);
  if (answer === null) return isLate ? <p className="py-2 text-body text-[color:var(--color-text-tertiary)]">{t("reading")}</p> : null;
  return answer.kind === "read" ? <ShownLines path={path} shows={answer.shows} /> : <p className="py-2 text-body text-[color:var(--color-text-secondary)]">{t("notKeptBody")}</p>;
}
