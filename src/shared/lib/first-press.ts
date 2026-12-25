import type { MouseEvent } from 'react';

/**
 * Answers only the first press of a click. What stands above or beside a control may go at the first
 * press of a double click and bring the control under the pointer: the second press is not for it.
 */
export const firstPress = <Pressed extends Element>(press: (event: MouseEvent<Pressed>) => void) => (event: MouseEvent<Pressed>) => {
  if (event.detail <= 1) press(event);
};
