import { focusWithoutTooltip } from '@/shared/ui/hints/tooltip';

export const focusHim = () => focusWithoutTooltip(document.querySelector<HTMLElement>('[data-testid="moru"]'), { preventScroll: true });
