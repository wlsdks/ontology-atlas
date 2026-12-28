/** The grounds, inks and measures the questions of Git share. */
export const QUESTION = {
  title: "text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-pretty break-words text-[color:var(--color-text-primary)]",
  sentence: "mt-1.5 text-body leading-body text-pretty text-[color:var(--color-text-secondary)]",
  branch: "text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]",
  acts: "mt-7 flex justify-end gap-2",
} as const;

/** Characters of a branch's name that stay where its middle gives way. */
export const KEPT_BRANCH_END = 14;
