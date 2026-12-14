import { beforeEach, describe, expect, it } from 'vitest';

import { menuItemForKey } from './menu-keys';

describe('menuItemForKey', () => {
  let menu: HTMLElement;
  const press = (key: string) => {
    const item = menuItemForKey(menu, key);
    item?.focus();
    return item?.textContent ?? null;
  };

  beforeEach(() => {
    document.body.innerHTML =
      '<div role="menu"><button role="menuitem">a</button><button role="menuitem" disabled>b</button><button role="menuitem">c</button></div>';
    menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  });

  it('steps through the enabled items, wraps at both ends and jumps with Home and End', () => {
    expect(['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'Home', 'End'].map(press)).toEqual(['a', 'c', 'a', 'c', 'a', 'c']);
  });

  it('enters from outside at the last item on ArrowUp', () => {
    expect(press('ArrowUp')).toBe('c');
  });

  it('leaves every other key alone', () => {
    expect(press('Enter')).toBeNull();
    expect(menuItemForKey(null, 'ArrowDown')).toBeNull();
  });
});
