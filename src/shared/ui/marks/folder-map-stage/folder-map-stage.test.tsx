import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { summarizeVaultMap } from '@/shared/lib/vault-folder/map-summary/map-summary';

import { FolderMapStage } from './folder-map-stage';

const summary = summarizeVaultMap([
  { slug: 'shop', frontmatter: { kind: 'project', domains: ['payments'] } },
  { slug: 'payments', title: 'Payments', frontmatter: { kind: 'domain' } },
]);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FolderMapStage', () => {
  it('composes no map while its box has no size, as when the stage is hidden below lg', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, 0));
    const { container } = render(<FolderMapStage mapKey="/shop" summary={summary} />);
    expect(container.querySelector('[data-stage-picture]')).toBeNull();
  });

  it('draws the map once its box has a size', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 640, 480));
    const { container } = render(<FolderMapStage mapKey="/shop" summary={summary} />);
    expect(container.querySelector('[data-stage-picture="summary"]')).not.toBeNull();
  });
});
