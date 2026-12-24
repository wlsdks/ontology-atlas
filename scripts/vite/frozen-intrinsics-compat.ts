import type { Plugin } from 'vite';

/**
 * The desktop window freezes built-in prototypes (`freezePrototype`), so a module assigning a property one of
 * them owns, as `@xterm/xterm`'s key-code namespace assigns `toString`, throws while it loads. Each rewrite
 * defines that property instead; text not found exactly once fails the build, so an upgrade is looked at again.
 */
export interface FrozenIntrinsicsRewrite {
  /** The end of the module path the rewrite applies to. */
  readonly file: string;
  readonly from: string;
  readonly to: string;
}

export const FROZEN_INTRINSICS_REWRITES: readonly FrozenIntrinsicsRewrite[] = [
  { file: '/@xterm/xterm/lib/xterm.mjs', from: 'o.toString=s;', to: 'Object.defineProperty(o,"toString",{value:s,writable:!0,configurable:!0,enumerable:!0});' },
  { file: '/@xterm/addon-webgl/lib/addon-webgl.mjs', from: 'r.toString=i;', to: 'Object.defineProperty(r,"toString",{value:i,writable:!0,configurable:!0,enumerable:!0});' },
];

/** The package names whose code a rewrite touches; the dev server must not pre-bundle them past the plugin. */
export const FROZEN_INTRINSICS_PACKAGES = ['@xterm/xterm', '@xterm/addon-webgl'] as const;

export function applyFrozenIntrinsicsRewrite(code: string, id: string): string | null {
  const path = id.split('?')[0]!.replaceAll('\\', '/');
  const rewrite = FROZEN_INTRINSICS_REWRITES.find((entry) => path.endsWith(entry.file));
  if (!rewrite) return null;
  const count = code.split(rewrite.from).length - 1;
  if (count !== 1) {
    throw new Error(
      `${rewrite.file}: expected the text ${JSON.stringify(rewrite.from)} exactly once, found ${count}. ` +
        'The package changed; check whether it still assigns a frozen prototype property, then update scripts/vite/frozen-intrinsics-compat.ts.',
    );
  }
  return code.replace(rewrite.from, rewrite.to);
}

export function frozenIntrinsicsCompat(): Plugin {
  return {
    name: 'atlas:frozen-intrinsics-compat',
    enforce: 'pre',
    transform(code, id) {
      const next = applyFrozenIntrinsicsRewrite(code, id);
      return next === null ? null : { code: next, map: null };
    },
  };
}
