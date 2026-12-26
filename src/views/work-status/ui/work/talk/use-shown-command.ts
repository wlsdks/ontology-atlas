import { createContext, useContext } from 'react';

import { spelledOut } from '@/features/acp-session';

import { withoutOwnFolder } from '../../../model/talk/own-folder';

/** The folder the task's agent works in. */
export const TaskFolder = createContext('');

/** What a step was about as its line shows it, and whole for whoever points at it. */
export function useShownCommand(): (about: string) => { shown: string; whole: string } {
  const folder = useContext(TaskFolder);
  return (about) => ({ shown: spelledOut(withoutOwnFolder(about, folder)), whole: spelledOut(about) });
}
