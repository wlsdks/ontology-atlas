import { expect, it } from 'vitest';
import type { VaultDoc } from '@/entities/docs-vault';
import { startWorkClock } from '../../../../tests/helpers/work-clock';
import { groupBriefing } from './briefing-model';

/** `count` capabilities, each citing its own file and four element files; a year of commits changing `count × 2.5` paths. */
function period(count: number) {
  const docs: VaultDoc[] = [];
  for (let c = 0; c < count; c += 1) {
    const elements = Array.from({ length: 4 }, (_, e) => `elements/el-${c}-${e}`);
    docs.push({ slug: `capabilities/cap-${c}`, title: `Capability ${c}`, frontmatter: { kind: 'capability', path: `src/area-${c % 40}/cap-${c}.ts`, elements } } as unknown as VaultDoc);
    elements.forEach((slug, e) => docs.push({ slug, title: slug, frontmatter: { kind: 'element', path: `src/area-${c % 40}/el-${c}-${e}/` } } as unknown as VaultDoc));
  }
  const paths = Array.from({ length: Math.round(count * 2.5) }, (_, p) => (p % 3 === 0 ? `src/area-${p % 40}/el-${p % count}-${p % 4}/file-${p}.ts` : `docs/note-${p}.md`));
  const commits = Array.from({ length: paths.length / 5 }, (_, k) => ({ hash: `h${k}`, subject: `change ${k}`, paths: paths.slice(k * 5, k * 5 + 5) }));
  return { docs, commits };
}

it('groups a period in time proportional to its paths, not paths × anchors', () => {
  const measure = (count: number) => {
    const { docs, commits } = period(count);
    groupBriefing(commits, docs, 'en');
    const times = [];
    for (let run = 0; run < 5; run += 1) {
      const spent = startWorkClock();
      groupBriefing(commits, docs, 'en');
      times.push(spent());
    }
    return times.sort((a, b) => a - b)[2]!;
  };
  const small = measure(250), large = measure(2000);
  console.log(JSON.stringify({ smallCapabilities: 250, largeCapabilities: 2000, smallMs: small, largeMs: large, ratio: large / small }));
  // Eight times the capabilities and the paths; quadratic grouping grows 64 times. Allow three times linear for noise.
  expect(large / small).toBeLessThan(24);
});
