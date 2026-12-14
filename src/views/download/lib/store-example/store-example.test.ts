import { describe, expect, it } from 'vitest';

import { storeExample } from '../../model/gateway-screens';
import { listedFiles } from './store-example';

describe('the Overview example commit', () => {
  it.each(['en', 'ko'])('lists files of every marked feature and counts the rest (%s)', (locale) => {
    const example = storeExample(locale);
    const { listed, more } = listedFiles(example);
    expect(listed.length + more).toBe(example.files.length);
    for (const { slug } of example.concepts) expect(listed.some((file) => file.concept === slug)).toBe(true);
    expect(listed.some((file) => file.concept === null)).toBe(true);
  });

  it('shows fewer features than files, which is what the headline claims', () => {
    const { files, concepts } = storeExample('en');
    expect(concepts.length).toBeLessThan(files.length);
    expect(storeExample('ko').files.map((file) => file.path)).toEqual(files.map((file) => file.path));
  });
});
