import { useTranslations } from "use-intl";
import { Check, Link2 } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { Button, type ButtonProps } from "@/shared/ui";

interface Props extends Omit<ButtonProps, "onClick"> {
  /** The file's place inside the folder, such as `capabilities/refund.md`. */
  path: string;
  testId?: string;
}

/** The button's label says the outcome and a polite live region reads it; no toast repeats it. */
export function CopyFilePathButton({
  path,
  testId,
  className,
  variant = "outline",
  size = "sm",
  ...props
}: Props) {
  const { state, copy } = useCopyFeedback(2000);
  const t = useTranslations("copyFilePath");

  const icon = state === "copied" ? <Check size={ICON_SIZE.md} /> : <Link2 size={ICON_SIZE.md} />;
  const label =
    state === "copied"
      ? t("copied")
      : state === "failed"
        ? t("failed")
        : t("label");

  return (
    <>
      <Button
        type="button"
        data-testid={testId}
        variant={variant}
        size={size}
        className={className}
        onClick={() => void copy(path)}
        {...props}
      >
        {icon}
        <span className="inline-grid">
          {[t("label"), t("copied"), t("failed")].map((option) => (
            <span
              key={option}
              aria-hidden={option === label ? undefined : true}
              className={option === label ? "col-start-1 row-start-1" : "invisible col-start-1 row-start-1"}
            >
              {option}
            </span>
          ))}
        </span>
      </Button>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {state === "idle" ? "" : label}
      </span>
    </>
  );
}
