import { useTranslations } from "use-intl";
import { useId, useState, type FormEvent } from "react";
import { useOntologyKindLabel } from "@/entities/ontology-class";
import { Button, Dialog, OntologyMapKindGlyph, controlClass } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";
import { Select } from "@/shared/ui/fields/select";
import { fieldLabel } from "@/shared/ui/control-class";
import { NEW_DOC_KINDS, type NewDocKind } from "../../model/use-doc-write-actions";

/** The kinds that belong to a domain; the map's form asks the same two. */
const KINDS_IN_DOMAIN: ReadonlySet<NewDocKind> = new Set(["capability", "element"]);

export function NewDocKindDialog({
  open,
  domains = [],
  openDomain = null,
  onSelect,
  onClose,
}: {
  open: boolean;
  domains?: ReadonlyArray<{ slug: string; title: string }>;
  /** The domain it starts in. */
  openDomain?: string | null;
  onSelect: (kind: NewDocKind, title: string, domain?: string) => Promise<string | undefined> | void;
  onClose: () => void;
}) {
  const t = useTranslations("docsVault.newDocDialog");
  const dialog = useTranslations("docsVault.dialog");
  const tBusy = useTranslations("docsVault.emptyFolder");
  const kindLabel = useOntologyKindLabel();
  const [kind, setKind] = useState<NewDocKind | null>(null);
  const [title, setTitle] = useState("");
  const domainLabelId = useId();
  const [chosenDomain, setChosenDomain] = useState<string | null>(null);
  const domain = chosenDomain ?? openDomain ?? "";
  const asksDomain = kind !== null && KINDS_IN_DOMAIN.has(kind) && domains.length > 0;
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  function close() {
    if (saving) return;
    setKind(null);
    setTitle("");
    setChosenDomain(null);
    setError(undefined);
    onClose();
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!kind || !title.trim() || saving) return;
    setSaving(true);
    let problem: string | undefined | void;
    try {
      problem = await (asksDomain && domain ? onSelect(kind, title.trim(), domain) : onSelect(kind, title.trim()));
    } catch (caughtError) {
      problem = dialog("createFailed", { message: caughtError instanceof Error ? caughtError.message : String(caughtError) });
    }
    setSaving(false);
    if (problem) {
      setError(problem);
      return;
    }
    setKind(null);
    setTitle("");
    setChosenDomain(null);
    setError(undefined);
    onClose();
  }

  return (
    <Dialog open={open} onClose={close} labelledBy="new-doc-kind-dialog-title">
      <p
        id="new-doc-kind-dialog-title"
        className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
      >
        {t("title")}
      </p>
      {!kind ? <>
      <p className="mt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
        {t("subtitle")}
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-2">
        {NEW_DOC_KINDS.map((kind) => (
          <li key={kind}>
            <button
              type="button"
              onClick={() => setKind(kind)}
              className={controlClass({ hoverBorder: 'strong',
                shape: "card",
                className: "w-full text-left",
              })}
            >
              <OntologyMapKindGlyph kind={kind} size={16} />
              <span className="text-body text-[color:var(--color-text-secondary)]">
                {kindLabel(kind)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={close}
        className={controlClass({ hoverInk: 'secondary',
          shape: "link",
          tone: "muted",
          className: "touch-hit-expand mt-3",
        })}
      >
        {t("cancel")}
      </button>
      </> : (
        <form onSubmit={(event) => void submit(event)} className="mt-4">
          <Input label={dialog("newDocTitlePrompt")} className="w-full" value={title}
            onChange={(event) => { setTitle(event.target.value); setError(undefined); }}
            error={error} autoFocus disabled={saving} />
          {asksDomain ? (
            <div className="mt-3 flex flex-col gap-1.5" data-testid="new-doc-domain">
              <span id={domainLabelId} className={fieldLabel()}>{t("domainLabel")}</span>
              <Select ariaLabelledby={domainLabelId} size="md" value={domain} onChange={setChosenDomain} disabled={saving}
                options={[{ value: "", label: t("domainNone") }, ...domains.map(({ slug, title: name }) => ({ value: slug, label: name }))]} />
            </div>
          ) : null}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={close} disabled={saving}>{t("cancel")}</Button>
            <Button type="submit" variant="primary" busy={saving} busyLabel={tBusy("starterBusy")} disabled={!title.trim()}>{t("create")}</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
