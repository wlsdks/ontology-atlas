// Judges a shell command for `.claude/hooks/block-npm-publish.sh`: a registry publish by any of the
// package tools, and an `npm pack` that writes a real archive.

import { startsOf } from './started-programs.mjs';
import { spelledSubstitutions } from './text-rules.mjs';

const TOOLS = new Set(['npm', 'pnpm', 'yarn', 'bun', 'lerna', 'changeset']);
// npm runs any unambiguous prefix of a command; on npm 11.13 "pu" is publish and "pa" is pack.
const NPM_PUBLISH = /^pu(?:b(?:l(?:i(?:sh?)?)?)?)?$/;
const NPM_PACK = /^pa(?:ck?)?$/;

const REASONS = {
  publish: 'A package publish command was detected. It publishes permanently to an external registry, so explicit user approval is required.',
  pack: "'npm pack' is about to run without --dry-run. Producing or uploading a real tarball requires user approval; add --dry-run for a read-only audit.",
};

function broken({ name, args }) {
  if (args.includes('publish') || (name === 'npm' && args.some((arg) => NPM_PUBLISH.test(arg)))) return 'publish';
  return name === 'npm' && args.some((arg) => NPM_PACK.test(arg)) && !args.includes('--dry-run') ? 'pack' : null;
}

/** Why this command may not run, or null. */
export function refusal(command) {
  const rule = [command, ...spelledSubstitutions(command)].flatMap((text) => startsOf(text, TOOLS)).map(broken).find(Boolean);
  return rule ? REASONS[rule] : null;
}

export const guard = { name: 'npm publish guard', hook: 'block-npm-publish.sh', basis: '.claude/rules/forbidden.md, section "npm publishing"' };
