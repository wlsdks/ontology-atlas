/** The object in the reply's last fenced JSON block; `null` when there is none or it does not parse. */
export function lastJsonBlock(reply: string | null): Record<string, unknown> | null {
  const last = [...(reply ?? '').matchAll(/```(?:json)?[ \t]*\r?\n([\s\S]*?)```/g)].at(-1)?.[1];
  if (last === undefined) return null;
  try {
    const parsed: unknown = JSON.parse(last);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
