import type { SettingValueName } from './settings-catalog-entry';

/** Names a string value by the message `${prefix}.${value}`; another value has no name. */
export function choiceName(prefix: string): (value: unknown) => SettingValueName | null {
  return (value) => (typeof value === 'string' ? { key: `${prefix}.${value}` } : null);
}

/** Names a boolean value by one of two messages. */
export function switchName(onKey: string, offKey: string): (value: unknown) => SettingValueName | null {
  return (value) => (typeof value === 'boolean' ? { key: value ? onKey : offKey } : null);
}

/** Names a string value by the message its own table gives it. */
export function tableName(keys: Readonly<Record<string, string>>): (value: unknown) => SettingValueName | null {
  return (value) => {
    const key = typeof value === 'string' ? keys[value] : undefined;
    return key ? { key } : null;
  };
}
