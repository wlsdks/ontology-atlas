/** The keys that differ by more than Command for Control between a Mac and the other systems. */
const onMac = process.platform === "darwin";

export const END_OF_TEXT = onMac ? "Meta+ArrowDown" : "Control+End";
export const FOLD_LIST = onMac ? "Meta+KeyB" : "Control+Shift+KeyB";
export const FOLD_RESULT = onMac ? "Meta+Alt+KeyB" : "Control+Shift+Alt+KeyB";
export const TURN_CONVERSATION = onMac ? "Meta+KeyJ" : "Control+Shift+KeyJ";
export const LEAVE_TERMINAL = onMac ? "Meta+;" : "Control+Shift+Semicolon";
export const LARGER_TERMINAL_TEXT = onMac ? "Meta+Equal" : "Control+Equal";
export const NEW_WORKTREE = onMac ? "Meta+KeyN" : "Control+Shift+KeyN";
/** The keys of two terminals that stand in Work together. */
export const PUT_BESIDE = onMac ? "Meta+Backslash" : "Control+Shift+Backslash";
export const ONLY_THIS_SIDE = onMac ? "Meta+Alt+Enter" : "Control+Shift+Alt+Enter";
export const TO_SIDE = (arrow: "Left" | "Right" | "Up" | "Down") => `${onMac ? "Meta+Alt" : "Control+Shift+Alt"}+Arrow${arrow}`;
