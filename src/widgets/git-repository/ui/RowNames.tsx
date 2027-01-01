import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";

import { namesOfRow, type RowName } from "../lib/row-names";
import { EnvironmentMark } from "./github/DeploymentFlags";
import { Found } from "./history/Subject";
import { ALONE_ONLY, BESIDE_ONLY } from "./row-place";
import { TagMark } from "./TagMark";

const SECONDARY = "text-[color:var(--color-text-secondary)]";

function Name({ name, found, isFirst }: { name: RowName; found: string | null; isFirst: boolean }) {
  const t = useTranslations("atlasGit.history");
  const only = isFirst ? null : ALONE_ONLY;
  if (name.as === "environment") return <EnvironmentMark environment={name.environment} className={cn("h-4.5", only)} />;
  if (name.as === "tag") return <TagMark title={name.text} className={cn(only)}><Found text={name.text} found={found} /></TagMark>;
  return <span title={t("upstreamHere", { upstream: name.text })} className={cn("min-w-0 truncate font-mono text-label", SECONDARY, only)}><Found text={name.text} found={found} /></span>;
}

const Others = ({ names, className }: { names: readonly RowName[]; className?: string }) =>
  names.length === 0 ? null : <span title={names.map(({ text }) => text).join("\n")} className={cn("shrink-0 text-label", SECONDARY, className)}>+{names.length}</span>;

/** The names on a commit, before its sentence. Beside an opened commit the first stands for them all. */
export function RowNames({ id, found, shown, rest }: { id: string; found: string | null } & ReturnType<typeof namesOfRow>) {
  return (
    <span id={id} data-testid="git-row-names" className="mr-2 flex max-w-3/5 min-w-0 shrink-0 items-center gap-1.5 @max-[30rem]/list:max-w-9/20">
      {shown.map((name, index) => <Name key={`${name.as} ${name.text}`} name={name} found={found} isFirst={index === 0} />)}
      <Others names={rest} className={ALONE_ONLY} />
      <Others names={[...shown.slice(1), ...rest]} className={BESIDE_ONLY} />
    </span>
  );
}
