import { definePreference } from './define-preference';

/** A choice among fixed numbers. */
export function numberPreference(key: string, values: readonly number[], fallback: number) {
  const stored = definePreference<string>({ key, values: values.map(String), fallback: String(fallback) });
  return {
    fallback,
    read: (): number => Number(stored.read()),
    write: (value: number): void => stored.write(String(value)),
    subscribe: stored.subscribe,
    use: (): number => Number(stored.use()),
  };
}
