import { Link } from '@/shared/ui/routing/link';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { useMemo } from "react";
import { useTranslations } from "use-intl";
import { CopyPlus, PencilLine } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { Button, InfoHint } from "@/shared/ui";
import { cn } from "@/shared/lib/cn";
import { projectEditAddress } from "@/entities/project";
import type { AppAddress } from "@/shared/lib/navigation/app-address";

interface Props {
  projectSlug?: string | null;
  className?: string;
  label?: string;
}

export function PublicQuickActions({
  projectSlug,
  className,
  label,
}: Props) {
  const t = useTranslations("publicQuickActions");
  const committed = useCommittedAddress();
  // The screen on show as text, the form a `returnTo` query carries back here.
  const returnTo = `${stripLocalePrefix(committed.pathname)}${committed.searchString}`;

  const newProjectAddress = useMemo(
    (): AppAddress => ({ to: "/$locale/project/new/", search: { returnTo } }),
    [returnTo],
  );

  const editProjectAddress = useMemo(
    () => (projectSlug ? projectEditAddress(projectSlug, { returnTo }) : null),
    [projectSlug, returnTo],
  );

  const shouldShowCreateAction = !projectSlug;

  return (
    <section
      aria-label={label ?? t("sectionAriaDefault")}
      className={cn(
        "rounded-sheet border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] px-3 py-3 shadow-[var(--shadow-elevation-1)]",
        className,
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-label text-[color:var(--color-text-quaternary)]">
          {t("sectionTitle")}
        </p>
        <InfoHint label={t("infoHintLabel")}>
          <div className="space-y-3">
            <p className="text-body-lg leading-title text-[color:var(--color-text-secondary)]">
              {t("infoHintBody")}
            </p>
            <dl className="space-y-2 text-body-lg">
              {shouldShowCreateAction ? (
                <div>
                  <dt className="font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
                    {t("infoNewTitle")}
                  </dt>
                  <dd className="mt-1 leading-title text-[color:var(--color-text-tertiary)]">
                    {t("infoNewBody")}
                  </dd>
                </div>
              ) : null}
              {editProjectAddress ? (
                <div>
                  <dt className="font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
                    {t("infoEditTitle")}
                  </dt>
                  <dd className="mt-1 leading-title text-[color:var(--color-text-tertiary)]">
                    {t("infoEditBody")}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>
        </InfoHint>
      </div>
      <div className="flex flex-wrap gap-2">
        {shouldShowCreateAction ? (
          <Link {...newProjectAddress} className="inline-flex">
            <Button type="button" size="sm">
              <CopyPlus size={ICON_SIZE.md} aria-hidden="true" />
              {t("buttonNew")}
            </Button>
          </Link>
        ) : null}
        {editProjectAddress ? (
          <Link {...editProjectAddress} className="inline-flex">
            <Button type="button" variant="ghost" size="sm">
              <PencilLine size={ICON_SIZE.md} aria-hidden="true" />
              {t("buttonEdit")}
            </Button>
          </Link>
        ) : null}
      </div>
    </section>
  );
}
