import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';

export const footButton = (className?: string) => controlClass({ shape: 'chip', size: 'md', scope: 'app', tone: 'secondary', hoverInk: 'strong', hoverSurface: 'lift', className: cn('flex-none border-transparent', className) });
