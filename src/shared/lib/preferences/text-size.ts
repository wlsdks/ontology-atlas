import { definePreference } from "./preference-storage/define-preference";

export const TEXT_SIZES = ["default", "large", "larger"] as const;

export type TextSize = (typeof TEXT_SIZES)[number];

export const TEXT_SIZE_ROOT_PERCENT: Readonly<Record<TextSize, number>> = {
  default: 100,
  large: 112.5,
  larger: 125,
};

export const TEXT_SIZE_ATTRIBUTE = "data-text-size";

export const DEFAULT_TEXT_SIZE: TextSize = "default";

const textSizePreference = definePreference<TextSize>({
  key: "atlas.appearance.text-size",
  values: TEXT_SIZES,
  fallback: DEFAULT_TEXT_SIZE,
});

export function writeTextSize(value: TextSize): void {
  textSizePreference.write(value);
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (value === DEFAULT_TEXT_SIZE) root.removeAttribute(TEXT_SIZE_ATTRIBUTE);
  else root.setAttribute(TEXT_SIZE_ATTRIBUTE, value);
}

export function useTextSize(): TextSize {
  return textSizePreference.use();
}

export function readTextSize(): TextSize {
  return textSizePreference.read();
}

export function resetTextSize(): void {
  writeTextSize(DEFAULT_TEXT_SIZE);
}

export function subscribeTextSize(onChange: () => void): () => void {
  return textSizePreference.subscribe(onChange);
}

/** The words of a conversation and of the box a message is written in, over the text size of the app. */
export const chatTextSize = definePreference<TextSize>({
  key: "atlas.chat.textSize",
  values: TEXT_SIZES,
  fallback: DEFAULT_TEXT_SIZE,
});
