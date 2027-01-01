import { useTranslations } from 'use-intl';

/** The tools of an agent that are between it and the person, under names only its makers use. */
const TOLD = { AskUserQuestion: 'asked', ExitPlanMode: 'planned' } as const;

/** What a step of a tool was about (`aboutStep`), which begins with the tool, in the person's words where the tool's name is none of theirs. */
export function useToolWord(): (about: string) => string {
  const t = useTranslations('workStatus.conversation.tool');
  return (about) => {
    const [tool = ''] = about.split(' ', 1);
    return Object.hasOwn(TOLD, tool) ? t(TOLD[tool as keyof typeof TOLD]) + about.slice(tool.length) : about;
  };
}
