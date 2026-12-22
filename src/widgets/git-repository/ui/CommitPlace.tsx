import { useTranslations } from "use-intl";

import { Button, Checkbox } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";

/** Where the next commit is written: its title and how many files go in. */
export function CommitPlace({ title, onTitle, ticked }: { title: string; onTitle: (text: string) => void; ticked: number }) {
  const t = useTranslations("atlasGit");
  return (
    <div data-testid="git-commit-place" className="flex shrink-0 flex-col gap-3 pb-3">
      <Input
        size="lg"
        leads
        aria-label={t("messageLabel")}
        placeholder={t("messageLabel")}
        value={title}
        onChange={(event) => onTitle(event.target.value)}
        className="w-full"
      />
      <div className="flex h-8 items-center gap-3.5">
        <Button size="sm" waiting={ticked === 0} data-testid="git-commit">
          {ticked === 0 ? t("confirmButton") : t("files.commit", { count: ticked })}
        </Button>
        <Checkbox label={t("pushOptIn")} className="text-body whitespace-nowrap" />
      </div>
    </div>
  );
}
