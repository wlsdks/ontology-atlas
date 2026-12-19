import { afterEach, describe, expect, it } from 'vitest';

import { focusIsOutsidePanel, openerToRemember } from './panel-dismissal';

afterEach(() => {
  document.body.innerHTML = '';
});

function seat() {
  document.body.innerHTML =
    '<button id="outside"></button><aside id="panel"><textarea id="inside"></textarea></aside>';
  return {
    panel: document.getElementById('panel')!,
    inside: document.getElementById('inside')!,
    outside: document.getElementById('outside')!,
  };
}

describe('openerToRemember', () => {
  it('remembers a control outside the panel, never the body or something inside', () => {
    const { panel, inside, outside } = seat();
    expect(openerToRemember(outside, panel)).toBe(outside);
    expect(openerToRemember(inside, panel)).toBeNull();
    expect(openerToRemember(document.body, panel)).toBeNull();
    expect(openerToRemember(null, panel)).toBeNull();
  });
});

describe('focusIsOutsidePanel', () => {
  it('is true only when focus rests on a real control outside the panel', () => {
    const { panel, inside, outside } = seat();
    expect(focusIsOutsidePanel(outside, panel)).toBe(true);
    expect(focusIsOutsidePanel(inside, panel)).toBe(false);
    expect(focusIsOutsidePanel(document.body, panel)).toBe(false);
    expect(focusIsOutsidePanel(null, panel)).toBe(false);
  });
});
