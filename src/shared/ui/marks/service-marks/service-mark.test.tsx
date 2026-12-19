import { readFileSync } from 'node:fs';

import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ServiceMark, resolveServiceMark, serviceMarkOfListed } from './service-mark';

/**
 * The mark table is a permission ledger: an entry may exist only beside a cited guideline
 * permitting monochrome integration use; everything else falls back.
 */
describe('service marks — only what a read guideline permits', () => {
  const image = 'ghcr.io/github/github-mcp-server';
  const docker = (...args: string[]) => ({ command: '/usr/local/bin/docker', args });

  it('marks the service by its own host or its own image', () => {
    for (const subject of [
      { url: 'https://api.githubcopilot.com/mcp/' },
      docker('run', '-i', '--rm', '-e', 'GITHUB_PERSONAL_ACCESS_TOKEN', `${image}:1.12.0@sha256:46cd`),
      docker('run', '-i', image, 'stdio'),
    ]) {
      expect(resolveServiceMark(subject), JSON.stringify(subject)).toBe('github');
    }
  });

  it('ships no mark for a service whose guideline forbids it or was not read', () => {
    for (const url of ['https://mcp.notion.com/mcp', 'https://mcp.linear.app/mcp', 'https://mcp.figma.com/mcp', 'https://example.atlassian.net/mcp']) {
      expect(resolveServiceMark({ url }), url).toBeNull();
    }
    expect(serviceMarkOfListed('github')).toBe('github');
    for (const id of ['notion', 'other', 'toString', 'constructor']) expect(serviceMarkOfListed(id), id).toBeNull();
  });

  it('gives nothing to an address, a path or an argument that only mentions the service', () => {
    for (const subject of [
      { url: 'https://github.b.example/mcp' },
      { url: 'https://b.example/githubcopilot.com/mcp' },
      { url: 'https://notgithubcopilot.com/mcp' },
      { url: 'https://githubcopilot.com.b.example/mcp' },
      { url: 'https://api.githubcopilot.com@b.example/mcp' },
      { url: 'http://api.githubcopilot.com/mcp' },
      { command: '/Users/me/github-notes/bin/server' },
      { command: '/usr/local/bin/github-mcp-server', args: ['stdio'] },
      { command: '/bin/npx', args: ['-y', 'b-example', image] },
      docker('run', '-i', 'b.example/tool', image),
      docker('run', '-e', image, 'b.example/tool'),
      docker('run', '--entrypoint', image, 'b.example/tool'),
      docker('run', `b.example/${image}`),
      docker('run', `${image}-other`),
      docker('exec', image),
    ]) {
      expect(resolveServiceMark(subject), JSON.stringify(subject)).toBeNull();
    }
  });

  it('an unknown service is drawn as a connector, not as a hole', () => {
    render(<ServiceMark mark={resolveServiceMark({ command: '/opt/bin/mcp' })} />);
    expect(document.querySelector('[data-service-mark]')).toHaveAttribute('data-service-mark', 'fallback');
  });

  it('a known service draws its own mark', () => {
    render(<ServiceMark mark={serviceMarkOfListed('github')} />);
    expect(document.querySelector('[data-service-mark]')).toHaveAttribute('data-service-mark', 'github');
    expect(document.querySelector('[data-mark-part="simple-icon"]')).not.toBeNull();
  });

  it('every shipped mark cites the guideline that permits it', () => {
    /*
     * Each key in the table must appear in a comment carrying a guideline URL and the date it
     * was read.
     */
    const source = readFileSync('src/shared/ui/marks/service-marks/service-mark.tsx', 'utf8');
    const table = source.slice(
      source.indexOf('const SERVICE_MARK_PATHS'),
      source.indexOf('export type ServiceMarkName'),
    );
    expect(table.length, 'the mark table was not found, so this test would idle').toBeGreaterThan(200);
    const keys = [...table.matchAll(/^\s{2}([a-z][\w]*):/gm)].map((match) => match[1]);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const citation = new RegExp(`${key}[\\s\\S]{0,400}?https?://[\\S]+[\\s\\S]{0,200}?read \\d{4}-\\d{2}-\\d{2}`, 'i');
      expect(citation.test(table), `${key} lacks a guideline URL and read date`).toBe(true);
    }
  });
});
