import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import { bundledSamples } from "@/entities/docs-vault";
import type { LocalVaultActions } from "@/entities/vault-session";
import { AtlasIcon } from "@/shared/ui/atlas-icon/atlas-icon";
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
      <button
        type="button"
        data-testid="door-example-open"
        onClick={() => void open(false)}
        disabled={busy || load !== "idle"}
        aria-busy={load === "loading"}
        className={controlClass({ shape: "row", className: "atlas-touch-floor w-auto min-w-0 justify-self-start gap-3 rounded-chip py-1.5 pl-3 pr-2 text-body text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-1)]" })}
      >
        <span className="grid w-5 shrink-0 place-items-center text-[color:var(--color-text-tertiary)]"><AtlasIcon name="map" size={18} /></span>
        <span className="grid min-w-0 text-left">
          <span className="truncate">{t("row")}</span>
          <span className="break-keep text-label text-[color:var(--color-text-quaternary)]">{t("hint")}</span>
        </span>
      </button>
      {load === "failed" ? (
        <p role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 break-keep pl-11 text-label text-[color:var(--color-status-danger)]">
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
