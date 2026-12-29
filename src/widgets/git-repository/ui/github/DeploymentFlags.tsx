import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import type { DeployedEnvironment } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { ARRIVAL_MARK } from "../../lib/github/check-states";
import { FLAG_ROW_HEIGHT, seatFlags } from "../../lib/github/line-layout";
import { ANSWER_IN } from "./answer-in";
import { CheckGlyph } from "./CheckGlyph";

const UNDER_THE_LINE = 8;

/** The name of an environment, with its state once that was asked. */
export function EnvironmentMark({ environment, className }: { environment: DeployedEnvironment; className: string }) {
  const { name, arrival } = environment;
  return (
    <span title={name} data-testid="git-environment" className={cn("flex min-w-0 items-center gap-1.25 rounded-micro bg-[color:var(--color-overlay-3)] px-1.75 text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]", className)}>
      {arrival === null ? null : <CheckGlyph state={ARRIVAL_MARK[arrival.state]} size={ICON_SIZE.sm} />}
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}

/** Under the line: on which commit each environment stands, and how many came after it. */
export function DeploymentFlags({ environments, news, branch, count, step }: {
  environments: readonly DeployedEnvironment[];
  /** Those that stand otherwise than before. */
  news: ReadonlySet<string>;
  branch: string;
  /** Commits on the line, each `step` wide. */
  count: number;
  step: number;
}) {
  const t = useTranslations("atlasGit.github.deploy");
  const flags = useMemo(() => environments.map((environment) => ({ environment, isOnLine: environment.behind !== null && environment.behind < count })), [environments, count]);
  const words = ({ onBranch, onThisComputer, behind }: DeployedEnvironment) =>
    behind === null ? (onThisComputer && !onBranch ? t("elsewhere", { branch }) : null) : behind === 0 ? t("same") : t("behind", { count: behind });
  const listRef = useRef<HTMLUListElement>(null);
  const [widths, setWidths] = useState<readonly number[]>([]);
  useLayoutEffect(() => {
    const drawn = [...(listRef.current?.children ?? [])].map((flag) => (flag.firstElementChild as HTMLElement).scrollWidth + 1);
    if (drawn.length !== widths.length || drawn.some((width, index) => Math.abs(width - widths[index]!) > 0.5)) setWidths(drawn);
  }, [flags, widths]);
  const seats = widths.length === flags.length
    ? seatFlags(flags.map(({ environment, isOnLine }, index) => ({ x: ((isOnLine ? count - 1 - environment.behind! : 0) + 0.5) * step, width: widths[index]! })), count * step)
    : null;
  const rows = Math.max(1, ...(seats ?? []).map(({ row }) => row + 1));
  return (
    <ul ref={listRef} aria-label={t("title")} className="relative" style={{ height: rows * FLAG_ROW_HEIGHT + 4 }}>
      {flags.map(({ environment, isOnLine }, index) => {
        const seat = seats?.[index];
        const said = words(environment);
        const top = UNDER_THE_LINE + (seat?.row ?? 0) * FLAG_ROW_HEIGHT;
        return (
          <li key={environment.id} data-testid="git-github-flag" data-on-line={isOnLine ? "" : undefined} className={cn("absolute flex", news.has(environment.name) && ANSWER_IN, seat === undefined && "invisible")} style={{ top, left: seat?.left ?? 0, width: seat?.width }}>
            <span className={cn("flex max-w-full items-center gap-2", seat?.isTurned && "flex-row-reverse")}>
              <EnvironmentMark environment={environment} className="h-5" />
              {said === null ? null : <span className="shrink-0 text-label whitespace-nowrap text-[color:var(--color-text-secondary)]">{said}</span>}
            </span>
            {isOnLine && seat !== undefined ? <span aria-hidden data-stem="" className="absolute bottom-full w-px bg-[color:var(--color-text-tertiary)]" style={{ left: seat.stem, height: top }} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
