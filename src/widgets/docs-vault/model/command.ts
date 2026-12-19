/**
 * One global command for the unified palette's `> ` mode; `icon` is an emoji string or a React
 * element.
 */
interface CommandRow {
  id: string;
  label: string;
  /**
   * Other words a person types for this command, matched like the label but never shown, so renamed
   * commands still answer to their old names.
   */
  keywords?: string;
  hint?: string;
  icon: React.ReactNode;
  shortcut?: string;
  visible?: boolean;
}

export type VaultCommand = CommandRow & (
  | { onRun: () => void | Promise<void>; opens?: never }
  /** The command is another list of the palette: it stays open and shows what this query finds. */
  | { opens: string; onRun?: never }
);
