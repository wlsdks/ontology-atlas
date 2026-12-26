/** The checks of one feature that can leave whole: this file goes with its folder. */
export const rules = [
  {
    order: 5102,
    command: 'pnpm exec playwright test tests/e2e/gray-area/text-scale.spec.ts',
    reason: 'the gray-area inspector at larger text sizes changed',
    matches: [
      /^src\/features\/gray-area\/ui\/(?:(?:finding|ask)\/[^/]+|GrayAreaInspector)\.tsx$/,
    ],
  },
];
