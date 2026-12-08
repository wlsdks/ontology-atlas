/**
 * The node-id rule for a concept name: how the map turns a reference such as `Payment Flow` into
 * the file name it points at (`payment-flow`). The map, its starter files and the door's map
 * picture resolve by this one rule.
 */
export function slugifyName(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^\w가-힣\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}
