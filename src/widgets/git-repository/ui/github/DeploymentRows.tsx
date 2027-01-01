import { ChevronDown } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { gapOnLine } from "../../lib/github/line-layout";
import type { Reach } from "../../lib/github/reaches";
import { ANSWER_IN } from "./answer-in";
import { FigureRow } from "./FigureRow";

const HEIGHT = 28;
const TICK = 14;

/** Under the line: how far each environment is, and a press over the commits that it lacks. */
export function DeploymentRows({ reaches, news, branch, count, step, isSlim, shown, listId, onShow }: {
  reaches: readonly Reach[];
  /** The environments that stand otherwise than before. */
  news: ReadonlySet<string>;
  branch: string;
  /** Commits on the line, each `step` wide. */
  count: number;
  step: number;
  isSlim: boolean;
  /** The one whose missing commits are listed. */
  shown: string | null;
  listId: string;
  onShow: (key: string | null) => void;
}) {
  const t = useTranslations("atlasGit.github.deploy");
  const ofRow = useTranslations("atlasGit.github.row");
  return (
    <ul aria-label={t("title")}>
      {reaches.map((reach) => {
        const { key, names, behind, arrival } = reach;
        const isShown = key === shown;
        const gap = behind === null || behind === 0 ? null : gapOnLine(behind, count, step, isSlim);
        const end = behind === null ? null : gap === null ? (count - 0.5) * step : gap.tick;
        const lacks = behind === null || behind === 0 ? null : t("lacks", { count: behind });
        const stands = behind === 0 && arrival === null ? t("reached") : behind === 0 && arrival === "unrecognized" ? t("same") : behind === null ? (reach.onThisComputer ? t("elsewhere", { branch }) : ofRow("notHere")) : null;
        const says = [arrival === "pending" || arrival === "failure" ? t(arrival) : null, gap?.hasWords ? null : lacks, stands].filter((words) => words !== null).join(", ");
        const named = names.join(", ");
        return (
          <FigureRow key={key} as="li" isSlim={isSlim} testId="git-github-reach" className={cn(names.some((name) => news.has(name)) && ANSWER_IN)} name={named} says={says === "" ? null : says} saysInk={arrival === "failure" ? "text-[color:var(--color-danger-text)]" : undefined}>
            <div className="relative h-7">
              {end === null ? null : (
                <svg aria-hidden width={count * step} height={HEIGHT} className="block overflow-visible">
                  <path d={`M${step / 2} ${HEIGHT / 2}H${end}`} strokeWidth={2} className="stroke-[color:var(--color-text-quaternary)] opacity-55" />
                  <path data-tick="" d={`M${end} ${(HEIGHT - TICK) / 2}v${TICK}`} strokeWidth={2} strokeLinecap="round" className="stroke-[color:var(--color-text-primary)]" />
                </svg>
              )}
              {gap === null || lacks === null ? null : (
                <button
                  type="button"
                  data-testid="git-github-lacks"
                  title={lacks}
                  aria-label={`${named}, ${lacks}`}
                  aria-expanded={isShown}
                  aria-controls={isShown ? listId : undefined}
                  onClick={() => onShow(isShown ? null : key)}
                  style={{ left: gap.left, width: gap.width }}
                  className={cn(
                    "absolute top-0 flex h-7 items-center gap-1.5 rounded-chip border-[1.5px] border-[color:var(--color-text-tertiary)] font-[var(--font-weight-emphasis)] whitespace-nowrap text-[color:var(--color-text-primary)] transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-2)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
                    isSlim ? "px-2" : "px-3",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate text-left tabular-nums">{gap.hasWords ? lacks : behind}</span>
                  <ChevronDown aria-hidden size={ICON_SIZE.sm} className={cn("shrink-0 text-[color:var(--color-text-secondary)] transition-transform", isShown && "rotate-180")} />
                </button>
              )}
            </div>
          </FigureRow>
        );
      })}
    </ul>
  );
}
