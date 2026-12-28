import { useTranslations } from "use-intl";

import { gitErrorMessage } from "@/shared/lib/git/tauri-git";
import type { GitSettingsElsewhere } from "@/shared/lib/git/repository/identity";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { Button } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";

import type { CommitName, NameWords } from "../../model/use-commit-name";
import { nameNotes } from "./CommitNameLine";
import { FormSentence } from "./FormSentence";

const NOT_WRITTEN: Record<GitSettingsElsewhere["why"], "settingsElsewhere" | "settingsVariable" | "settingsOverruled"> = {
  outside: "settingsElsewhere",
  variable: "settingsVariable",
  overruled: "settingsOverruled",
};

/** The name and email of this repository's commits, written to its own settings by the press alone. */
export function CommitNameFields({ name, isAsked = true, onCancel, onSet }: { name: CommitName; /** What stands over them does not say why they are missing. */ isAsked?: boolean; onCancel: () => void; onSet: () => void }) {
  const t = useTranslations("atlasGit");
  const lookup = useFailureLookup();
  const { words, said, isMissing } = name;
  const waits = words.name.trim() === "" || words.email.trim() === "" || name.isSetting;
  const set = () => {
    if (!waits) void name.set().then((isSet) => isSet && onSet());
  };
  const field = (part: keyof NameWords) => (
    <Input
      leads
      label={t(`identity.${part}`)}
      data-testid={`git-name-${part}`}
      autoComplete="off"
      autoCapitalize="off"
      spellCheck={false}
      value={words[part]}
      onChange={(event) => name.write({ ...words, [part]: event.target.value })}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.metaKey || event.ctrlKey || isImeComposing(event)) return;
        // The press this opens takes the focus, and would take the rest of this keystroke.
        event.preventDefault();
        set();
      }}
      className="min-w-0"
    />
  );
  return (
    <div
      data-testid="git-name-fields"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || isMissing) return;
        event.stopPropagation();
        onCancel();
      }}
      className="flex flex-col gap-3"
    >
      {isMissing && isAsked ? <FormSentence>{t("identity.missing")}</FormSentence> : null}
      {/* Side by side in the commit form, one under the other in a column too narrow for an address. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
        {field("name")}
        {field("email")}
      </div>
      <FormSentence>{t("identity.scope")}</FormSentence>
      {isMissing ? null : nameNotes(name.identity, t).map((note) => <FormSentence key={note} ink="tertiary">{note}</FormSentence>)}
      <div role="alert" className="contents">
        {said?.kind === "elsewhere" ? (
          <FormSentence ink="warning">{t(`identity.${NOT_WRITTEN[said.why]}`, { path: said.file, name: said.file })}</FormSentence>
        ) : said?.kind === "failed" ? (
          <FormSentence ink="warning">{gitErrorMessage(said.error, lookup)}</FormSentence>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" waiting={waits} data-testid="git-name-set" onClick={set}>
          {t("identity.set")}
        </Button>
        {isMissing ? null : (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            {t("cancelButton")}
          </Button>
        )}
      </div>
    </div>
  );
}
