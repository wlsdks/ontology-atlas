import { BrandWaitingMark } from './brand-waiting-mark';

export function BrandPortrait({ expression, held }: { expression: 'curious'; held?: boolean }) {
  return (
    <span data-brand-portrait={expression} data-brand-native-size="128" className="inline-flex shrink-0">
      <BrandWaitingMark active motion="curious" scale={2} held={held} />
    </span>
  );
}
