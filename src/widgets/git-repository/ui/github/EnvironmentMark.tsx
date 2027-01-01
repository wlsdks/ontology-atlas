import type { DeployedEnvironment } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { ARRIVAL_MARK } from "../../lib/github/check-states";
import { CheckGlyph } from "./CheckGlyph";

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
