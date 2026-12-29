import type { SettledAnswer } from '@/shared/contract/vault';

export const settledAnswerKey = ({ slug, line }: Pick<SettledAnswer, 'slug' | 'line'>): string => `answer:${slug}:${line}`;
