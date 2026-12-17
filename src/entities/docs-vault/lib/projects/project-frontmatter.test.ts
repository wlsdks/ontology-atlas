import { describe, expect, it } from 'vitest';
import {
  buildStarterDisplaySync,
  isStarterProjectDescription,
  projectStartKeys,
  projectToFrontmatter,
} from './project-frontmatter';

describe('isStarterProjectDescription (#9)', () => {
  it('detects the starter body summary boilerplate', () => {
    expect(
      isStarterProjectDescription(
        'Write a one- or two-line summary of your project here — what / for whom / why.',
      ),
    ).toBe(true);
  });

  it('is false for a real user description', () => {
    expect(isStarterProjectDescription('결제 흐름을 조율하는 서비스')).toBe(false);
    expect(isStarterProjectDescription('A billing orchestration service')).toBe(false);
  });

  it('is false for empty / nullish', () => {
    expect(isStarterProjectDescription('')).toBe(false);
    expect(isStarterProjectDescription(null)).toBe(false);
    expect(isStarterProjectDescription(undefined)).toBe(false);
  });
});

describe('buildStarterDisplaySync (C6)', () => {
  it('refreshes display_<locale> keys that are still at the starter default', () => {
    const updates = buildStarterDisplaySync(
      { kind: 'project', title: 'My project', display_ko: '내 프로젝트', display_en: 'My project' },
      'Acme Console',
    );
    expect(updates).toEqual({ display_ko: 'Acme Console', display_en: 'Acme Console' });
  });

  it('never overwrites a customized display name', () => {
    const updates = buildStarterDisplaySync(
      { kind: 'project', display_ko: '아크메 콘솔', display_en: 'Acme Console' },
      'Renamed',
    );
    expect(updates).toEqual({});
  });

  it('syncs only the locale(s) still at a starter default', () => {
    const updates = buildStarterDisplaySync(
      { kind: 'project', display_ko: '내 프로젝트', display_en: 'Acme Console' },
      'Acme',
    );
    expect(updates).toEqual({ display_ko: 'Acme' });
  });

  it('returns nothing for a blank new name or missing display keys', () => {
    expect(buildStarterDisplaySync({ display_ko: '내 프로젝트' }, '   ')).toEqual({});
    expect(buildStarterDisplaySync({ kind: 'project', title: 'X' }, 'Y')).toEqual({});
  });
});

describe('projectToFrontmatter', () => {
  const minimal = {
    slug: 'auth-hub',
    name: '인증 허브',
    category: 'platform',
    status: 'active',
    description: '인증 흐름의 단일 진입',
  };

  it('serializes required fields', () => {
    const fm = projectToFrontmatter(minimal);
    expect(fm.kind).toBe('project');
    expect(fm.slug).toBe('auth-hub');
    expect(fm.name).toBe('인증 허브');
    expect(fm.category).toBe('platform');
    expect(fm.status).toBe('active');
    expect(fm.description).toBe('인증 흐름의 단일 진입');
  });

  it('omits empty optional fields', () => {
    const fm = projectToFrontmatter({
      ...minimal,
      tags: [],
      stack: [],
      dependencies: [],
      owner: '   ',
      isHub: false,
    });
    expect(fm.tags).toBeUndefined();
    expect(fm.stack).toBeUndefined();
    expect(fm.dependencies).toBeUndefined();
    expect(fm.owner).toBeUndefined();
    expect(fm.isHub).toBeUndefined();
  });

  it('splits position into positionX and positionY', () => {
    const fm = projectToFrontmatter({
      ...minimal,
      position: { x: 120.5, y: -40 },
    });
    expect(fm.positionX).toBe(120.5);
    expect(fm.positionY).toBe(-40);
  });

  it('serializes isHub true', () => {
    const fm = projectToFrontmatter({ ...minimal, isHub: true });
    expect(fm.isHub).toBe(true);
  });
});

describe('projectStartKeys', () => {
  it('starts a project with the form keys and no name beside its title', () => {
    const keys = projectStartKeys({ slug: 'store', name: 'Shop front', owner: 'Mina', tags: ['retail'] });
    expect(keys).toEqual({ slug: 'store', owner: 'Mina', tags: ['retail'] });
  });
});
