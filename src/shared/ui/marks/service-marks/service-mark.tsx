import type { SVGProps } from 'react';
import { Plug } from 'lucide-react';

import { cn } from '@/shared/lib/cn';

import { ICON_SIZE } from '../../tokens/icon-size';
import { GITHUB_MARK_ELSEWHERE } from './github-mark';

/**
 * 20px monochrome marks for connector services, copied from Simple Icons (CC0). CC0 does not cover
 * trademark, so a mark ships only when the brand guideline permits monochrome use
 * (`service-mark.test.tsx` reads the citations).
 */
const SERVICE_MARK_PATHS: Record<string, string> = {
  /*
   * GitHub's brand page (https://brand.github.com), read 2026-09-05, permits the monochrome mark to
   * show an integration; https://brand.github.com/foundations/logo, read 2026-12-25, in white or black.
   */
  github:
    'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12',
};

export type ServiceMarkName = keyof typeof SERVICE_MARK_PATHS;

/** What a connector runs. Its name is left out on purpose: a name is whatever its writer typed. */
export interface ServiceMarkSubject {
  url?: string | null;
  command?: string | null;
  args?: readonly string[];
}

/**
 * The hosts and container images a service publishes its own MCP server at. A host matches itself and
 * its subdomains, over `https` only. A table even at one row, because a re-added mark drops in as one
 * line once its guideline is read.
 */
const SERVICE_MARK_SOURCES: ReadonlyArray<{ mark: ServiceMarkName; hosts: readonly string[]; images: readonly string[] }> = [
  { mark: 'github', hosts: ['githubcopilot.com'], images: ['ghcr.io/github/github-mcp-server'] },
];

/** The `docker run` options read here, and whether each takes the next argument as its value. */
const DOCKER_RUN_OPTIONS: ReadonlyMap<string, boolean> = new Map([
  ['-i', false],
  ['--interactive', false],
  ['--init', false],
  ['--rm', false],
  ['-e', true],
  ['--env', true],
]);

/** The image `docker run` starts, without tag and digest; `null` when an option this does not read could change it. */
function dockerImage(command: string, args: readonly string[]): string | null {
  if (!/^(?:.*[/\\])?docker$/.test(command) || args[0] !== 'run') return null;
  for (let index = 1; index < args.length; index += 1) {
    const argument = args[index]!;
    if (!argument.startsWith('-')) return argument.replace(/@.*$/, '').replace(/:[^:/]*$/, '');
    const takesValue = DOCKER_RUN_OPTIONS.get(argument);
    if (takesValue === undefined) return null;
    if (takesValue) index += 1;
  }
  return null;
}

function httpsHost(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.hostname : null;
  } catch {
    return null;
  }
}

/**
 * The service's own mark, only where the address's host or the container image is the service's own;
 * `null` means the caller draws the fallback. A name, a path or an argument that merely mentions the
 * service earns nothing, since a link from outside writes all three.
 */
export function resolveServiceMark({ url, command, args = [] }: ServiceMarkSubject): ServiceMarkName | null {
  const host = url ? httpsHost(url) : null;
  const image = command ? dockerImage(command, args) : null;
  for (const { mark, hosts, images } of SERVICE_MARK_SOURCES) {
    if (host && hosts.some((own) => host === own || host.endsWith(`.${own}`))) return mark;
    if (image && images.includes(image)) return mark;
  }
  return null;
}

/** The mark of a service Atlas itself lists by `id`, such as a row of its import picker. */
export function serviceMarkOfListed(id: string): ServiceMarkName | null {
  return Object.hasOwn(SERVICE_MARK_PATHS, id) ? id : null;
}

export interface ServiceMarkProps
  extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height' | 'viewBox' | 'children'> {
  mark: ServiceMarkName | null | undefined;
}

export function ServiceMark({ mark, className, ...rest }: ServiceMarkProps) {
  const path = mark ? SERVICE_MARK_PATHS[mark] : undefined;
  return (
    <span
      aria-hidden
      data-service-mark={path ? mark : 'fallback'}
      className={cn('inline-flex size-5 shrink-0 items-center justify-center', className)}
    >
      {path ? (
        <svg
          viewBox="0 0 24 24"
          fill="white"
          // Decorative: the row names the service in text beside it.
          aria-hidden
          focusable="false"
          className={cn('size-full', GITHUB_MARK_ELSEWHERE)}
          {...rest}
        >
          <path data-mark-part="simple-icon" d={path} />
        </svg>
      ) : (
        /* An unrecognised service still reads as an MCP connector instead of a broken image. */
        <Plug size={ICON_SIZE.lg} aria-hidden focusable="false" />
      )}
    </span>
  );
}
