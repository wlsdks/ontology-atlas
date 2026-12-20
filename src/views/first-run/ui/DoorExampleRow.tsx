import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import { bundledSamples } from "@/entities/docs-vault";
import type { LocalVaultActions } from "@/entities/vault-session";
import { controlClass } from "@/shared/ui/control-class";

const EXAMPLE = "storefront";

type ExampleLoad = "idle" | "loading" | "failed";

/**
 * The Open group's example row: the bundled online store, read only. Its data is fetched on the
 * press, never before, and handed to `onOpen`; a failed fetch keeps the door and says so with
 * Try again. Nothing here writes to disk, IndexedDB or the folder list.
 */
export function DoorExampleRow({ busy, onOpen }: { busy: boolean; onOpen: LocalVaultActions['openExample'] }) {
  const t = useTranslations("firstRun.example");
  const locale = useLocale();
  const [load, setLoad] = useState<ExampleLoad>("idle");
  const hintId = useId();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The session takes the fetch at the press, so a folder chosen while it loads still wins.
  const open = async (again: boolean) => {
    setLoad("loading");
    const opening = await onOpen(again ? bundledSamples.retry(EXAMPLE, locale) : bundledSamples.load(EXAMPLE, locale));
    if (!mounted.current) return;
    setLoad(opening === "missing" ? "failed" : "idle");
  };

  return (
    <div data-testid="door-example" data-example-load={load} className="grid gap-1">
      {/*
        A link, not a row: it goes to a map rather than adding a folder, so it must not wear a
        folder record's icon column and two lines. Its hint stays outside the press and is announced with it.
      */}
      <p className="break-keep text-label text-[color:var(--color-text-tertiary)]">
        <button
          type="button"
          data-testid="door-example-open"
          data-door-action="example"
          onClick={() => void open(false)}
          disabled={busy || load !== "idle"}
          aria-busy={load === "loading"}
          aria-describedby={hintId}
          className={controlClass({ shape: "link", size: "lg", tone: "accent", className: "align-baseline hover:underline" })}
        >
          {t("row")}
        </button>
        <span aria-hidden> · </span>
        <span id={hintId} data-testid="door-example-hint">{t("hint")}</span>
      </p>
      {load === "failed" ? (
        <p role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 break-keep text-label text-[color:var(--color-status-danger)]">
          {t("loadFailed")}
          <button
            type="button"
            data-testid="door-example-retry"
            onClick={() => void open(true)}
            className={controlClass({ shape: "link", tone: "default", hoverInk: "strong", className: "text-label" })}
          >
            {t("retry")}
          </button>
        </p>
      ) : null}
    </div>
  );
}
