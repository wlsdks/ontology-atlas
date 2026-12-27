/** The keys that differ by more than Command for Control between a Mac and the other systems. */
const onMac = process.platform === "darwin";

export const END_OF_TEXT = onMac ? "Meta+ArrowDown" : "Control+End";
export const FOLD_LIST = onMac ? "Meta+KeyB" : "Control+Shift+KeyB";
export const FOLD_RESULT = onMac ? "Meta+Alt+KeyB" : "Control+Shift+Alt+KeyB";
export const TURN_CONVERSATION = onMac ? "Meta+KeyJ" : "Control+Shift+KeyJ";
export const LEAVE_TERMINAL = onMac ? "Meta+;" : "Control+Shift+Semicolon";
export const LARGER_TERMINAL_TEXT = onMac ? "Meta+Equal" : "Control+Equal";
export const SELECT_ALL_IN_TERMINAL = onMac ? "Meta+KeyA" : "Control+Shift+KeyA";
