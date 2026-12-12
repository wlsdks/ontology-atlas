import { describe, expect, it } from 'vitest';
import type { Category } from '@/entities/category';
import type { Project } from '@/entities/project';
import {
  findProjectPlacement,
  PROJECT_CARD_HEIGHT,
  PROJECT_CARD_WIDTH,
} from './placement';

function category(overrides: Partial<Category> = {}): Category {
  return {
    id: 'planned',
    label: '예정',
    order: 0,
    position: { x: 0, y: 0 },
    size: { width: 1200, height: 900 },
    radius: 320,
    borderStyle: 'solid',
    ...overrides,
  };
}

function project(slug: string, position: { x: number; y: number }, categoryId = 'planned'): Project {
  return {
    slug,
    name: slug,
    category: categoryId,
    status: 'idea',
    description: '',
    tags: [],
    stack: [],
    links: [],
    dependencies: [],
    screenshots: [],
    timeline: {},
    isHub: false,
    position,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

describe('findProjectPlacement', () => {
  it('returns a position inside the category bounds', () => {
    const next = findProjectPlacement(category(), []);

    expect(next.x).toBeGreaterThanOrEqual(-600);
    expect(next.y).toBeGreaterThanOrEqual(-450);
    expect(next.x + PROJECT_CARD_WIDTH).toBeLessThanOrEqual(600);
    expect(next.y + PROJECT_CARD_HEIGHT).toBeLessThanOrEqual(450);
  });

  it('finds a different slot when the first one is occupied', () => {
    const planned = category();
    const first = findProjectPlacement(planned, []);
    const second = findProjectPlacement(planned, [project('first', first)]);

    expect(second).not.toEqual(first);
  });

  it('ignores projects from other categories', () => {
    const planned = category();
    const next = findProjectPlacement(planned, [project('consulting-project', { x: -110, y: -70 }, 'consulting')]);

    expect(next).toEqual(findProjectPlacement(planned, []));
  });
});
