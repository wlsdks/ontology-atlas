import { Check, Clipboard, Route, X } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { cn } from "@/shared/lib/cn";
import { CHROME_STATUS_CHIP_CLASS, Tooltip, controlClass } from "@/shared/ui";

export interface TopologyPathChipProps {
  label: string;
  /** "N hops" or "no path"; never truncates, since the endpoint names give way first. */
  outcome?: string | null;
  resolved: boolean;
  copyPacketLabel: string;
  copyPacketCopied: boolean;
  copyPacketAriaLabel: string;
  copyPacketCopiedAriaLabel: string;
  onCopyPacket: () => void;
  clearAriaLabel: string;
  onClear: () => void;
}

const CHIP_ACTION_CLASS = controlClass({
  hoverInk: "strong",
  shape: "icon",
  size: "sm",
  tone: "muted",
});

export function TopologyPathChip({
  label,
  outcome = null,
  resolved,
  copyPacketLabel,
  copyPacketCopied,
  copyPacketAriaLabel,
  copyPacketCopiedAriaLabel,
  onCopyPacket,
  clearAriaLabel,
  onClear,
}: TopologyPathChipProps) {
  const fullLabel = outcome ? `${label} · ${outcome}` : label;
  return (
    <div
      data-testid="topology-path-chip"
      role="status"
      className={cn(CHROME_STATUS_CHIP_CLASS, "max-w-md")}
    >
      <span title={fullLabel} className="flex min-w-0 items-center gap-1.5">
        <Route size={ICON_SIZE.md} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
        <span
          data-testid="topology-path-chip-label"
          className="min-w-[12ch] truncate"
        >
          {label}
        </span>
        {outcome ? (
          <span
            data-testid="topology-path-chip-outcome"
            className="shrink-0 whitespace-nowrap text-[color:var(--color-text-primary)]"
          >
            <span aria-hidden className="text-[color:var(--color-text-quaternary)]">· </span>
            {outcome}
          </span>
        ) : null}
      </span>
      {resolved ? (
        <Tooltip content={copyPacketLabel} side="bottom">
          <button
            type="button"
            data-testid="topology-path-chip-copy-packet"
            onClick={onCopyPacket}
            aria-label={copyPacketCopied ? copyPacketCopiedAriaLabel : copyPacketAriaLabel}
            className={CHIP_ACTION_CLASS}
          >
            {copyPacketCopied ? (
              <Check size={ICON_SIZE.md} aria-hidden />
            ) : (
              <Clipboard size={ICON_SIZE.md} aria-hidden />
            )}
          </button>
        </Tooltip>
      ) : null}
      <Tooltip content={clearAriaLabel} side="bottom">
        <button
          type="button"
          onClick={onClear}
          aria-label={clearAriaLabel}
          data-testid="topology-path-chip-clear"
          className={`${CHIP_ACTION_CLASS} -mr-1`}
        >
          <X size={ICON_SIZE.md} aria-hidden />
        </button>
      </Tooltip>
    </div>
  );
}
