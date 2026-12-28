import { useTranslations } from "use-intl";

import { Link } from '@/shared/ui/routing/link';
import { cn } from "@/shared/lib/cn";
import { AGENTS_CHAT_ADDRESS } from "@/shared/config/destinations";
import { buttonVariants } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";

/**
 * The label says what the press is for: "Agents" beside a refused press names a place, not a repair. It repairs only the coding-agent clause of `stage.blockedNoAgent`, not the local-address
 * clause, so it opens the coding-agents tab by name: a plain arrival at Agents lands on MCP for a
 * folder no agent reads yet. Absent on the web.
 */
export function AgentDoor({
  testId,
  variant = "button",
}: {
  testId?: string;
  /** `link` for a door that ends a sentence rather than standing beside a refused press. */
  variant?: "button" | "link";
}) {
  const t = useTranslations("library");
  if (variant === "link") {
    return (
      <Link
        {...AGENTS_CHAT_ADDRESS}
        data-testid={testId ?? "library-agent-door"}
        className={controlClass({
          shape: "link",
          size: "lg",
          tone: "accent",
          hoverInk: "strong",
          className: "max-w-full self-start",
        })}
      >
        <span className="min-w-0 truncate">{t("start.noAgentLink")}</span>
      </Link>
    );
  }
  return (
    <Link
      {...AGENTS_CHAT_ADDRESS}
      data-testid={testId ?? "library-agent-door"}
      /*
       * `outline`, not `primary`: the press this stands beside is refused, and the way
       * out of a refusal is not the strongest box on the screen. `sm` matches the Ask
       * button it sits near in step three.
       */
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "max-w-full")}
    >
      {t("start.noAgentLink")}
    </Link>
  );
}
