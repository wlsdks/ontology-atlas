import { describe, expect, it } from 'vitest';

import { buildFromCodePrompt } from './build-from-code-prompt';

describe('build-from-code prompt', () => {
  const prompt = buildFromCodePrompt('/Users/dana/my-product', null, '/Users/dana/my-product/atlas');

  it('names the tools the run writes and finishes with', () => {
    for (const tool of ['`validate_vault`', '`connect_project_source`', '`finalize_project_meaning`']) {
      expect(prompt).toContain(tool);
    }
  });

  it('forbids writing both directions between one pair', () => {
    expect(prompt.replace(/\s+/g, ' ')).toContain('Never write both directions between one pair');
  });

  it('does not send the agent to the bulk evaluator route', () => {
    expect(prompt).not.toMatch(/canWrite|writePlan|qualification/);
  });

  it('inspects the project that contains the vault and names where the vault sits', () => {
    expect(prompt).toContain('`/Users/dana/my-product`');
    expect(prompt).toContain('`/Users/dana/my-product/atlas`');
  });

  it('says where the map stands when the project keeps it beside its documents', () => {
    const beside = buildFromCodePrompt('/work/shop', null, '/work/shop/docs/ontology');
    expect(beside).toContain('`/work/shop/docs/ontology`');
    expect(beside).not.toContain('/work/shop/atlas');
  });

  it('names the opened folder as the code when the vault is the code folder itself', () => {
    const own = buildFromCodePrompt('/Users/dana/my-product', 'my-product', '/Users/dana/my-product');
    expect(own).toContain('`/Users/dana/my-product`');
    expect(own).not.toContain('/Users/dana/my-product/atlas');
  });

  it('asks for replies in the app language, and adds nothing for English', () => {
    expect(buildFromCodePrompt('/code', null, '/code/atlas', 'ko')).toContain('Talk to me in Korean');
    expect(buildFromCodePrompt('/code', null, '/code/atlas', 'ja-JP')).toContain('Talk to me in Japanese');
    expect(buildFromCodePrompt('/code', null, '/code/atlas', 'en')).not.toContain('Talk to me in');
  });
});
