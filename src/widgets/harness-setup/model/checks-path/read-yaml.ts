import { parseDocument } from 'yaml';

/**
 * Repository YAML read as data: YAML 1.2 core schema (so `on:` stays a key), duplicate keys
 * refused, and alias expansion capped so a crafted file cannot grow without bound.
 */

/** Aliases a document may expand; a workflow uses a handful at most. */
const MAX_ALIAS_COUNT = 50;

export type YamlRead = { ok: true; value: unknown } | { ok: false };

export function readYaml(text: string): YamlRead {
  try {
    const document = parseDocument(text, { version: '1.2', schema: 'core', uniqueKeys: true, prettyErrors: false, logLevel: 'silent' });
    if (document.errors.length > 0) return { ok: false };
    return { ok: true, value: document.toJS({ maxAliasCount: MAX_ALIAS_COUNT }) };
  } catch {
    return { ok: false };
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
